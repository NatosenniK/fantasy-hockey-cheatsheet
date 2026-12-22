import { DateService } from '@/app/utils/date.util'
import { NHLPlayerAPI, fetchNHLWithRetry } from './nhl-player.api'
import {
	Game,
	GameLog,
	Games,
	GoalieProfile,
	PlayerProfile,
	SkaterProfile,
	SkaterRealtimeStats,
} from './nhl-player.types'

const statsApiBaseUrl = 'https://api.nhle.com/stats/rest/en'
const webApiBaseUrl = 'https://api-web.nhle.com/v1'
const BULK_CACHE_TTL_MS = 15 * 60 * 1000 // 15 minutes
const SCHEDULE_LIVE_CACHE_TTL_MS = 2 * 60 * 1000 // 2 minutes so live/final gameStates stay fresh

export interface BulkSkaterRow {
	playerId: number
	skaterFullName: string
	lastName: string
	teamAbbrevs: string
	positionCode: string
	gamesPlayed: number
	goals: number
	assists: number
	points: number
	plusMinus: number
	penaltyMinutes: number
	ppGoals: number
	ppPoints: number
	shGoals: number
	shPoints: number
	shots: number
	shootingPct: number
	timeOnIcePerGame: number
}

export interface BulkGoalieRow {
	playerId: number
	goalieFullName: string
	lastName: string
	teamAbbrevs: string
	gamesPlayed: number
	gamesStarted: number
	wins: number
	losses: number
	otLosses: number
	shutouts: number
	goalsAgainst: number
	saves: number
	shotsAgainst: number
	savePct: number
	goalsAgainstAverage: number
}

export interface LeagueBulkSnapshot {
	season: string
	skatersById: Map<number, BulkSkaterRow>
	goaliesById: Map<number, BulkGoalieRow>
	recentSkatersById: Map<number, BulkSkaterRow>
	recentGoaliesById: Map<number, BulkGoalieRow>
	realtimeById: Map<number, SkaterRealtimeStats>
	skatersByNormName: Map<string, BulkSkaterRow[]>
	goaliesByNormName: Map<string, BulkGoalieRow[]>
}

let bulkSnapshotCache: { fetchedAt: number; data: LeagueBulkSnapshot } | null = null
let bulkSnapshotInFlight: Promise<LeagueBulkSnapshot> | null = null

const weeklyScheduleCacheByWeek = new Map<string, { fetchedAt: number; map: Map<string, Games> }>()
const weeklyScheduleInFlightByWeek = new Map<string, Promise<Map<string, Games>>>()

export function normalizePlayerName(name: string): string {
	return name
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
}

function secondsToToiString(seconds: number): string {
	const safe = Math.max(0, Math.round(seconds || 0))
	const mins = Math.floor(safe / 60)
	const secs = safe % 60
	return `${mins}:${secs.toString().padStart(2, '0')}`
}

function getLatestTeamFromAbbrevs(teamAbbrevs: string, fallback: string): string {
	if (!teamAbbrevs) return fallback
	const parts = teamAbbrevs
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
	return parts[parts.length - 1] || fallback
}

async function fetchPaginatedStats<T>(endpoint: string, sort: Array<{ property: string; direction: string }>, cayenneExp: string, isAggregate: boolean, isGame: boolean): Promise<T[]> {
	const sortParam = encodeURIComponent(JSON.stringify(sort))
	const factParam = encodeURIComponent('gamesPlayed>=1')
	const cayenneParam = encodeURIComponent(cayenneExp)
	const pageSize = 100

	const buildUrl = (start: number) =>
		`${statsApiBaseUrl}/${endpoint}?isAggregate=${isAggregate}&isGame=${isGame}&sort=${sortParam}&start=${start}&limit=${pageSize}&factCayenneExp=${factParam}&cayenneExp=${cayenneParam}`

	const firstRes = await fetchNHLWithRetry(buildUrl(0), { next: { revalidate: 900 } })
	if (!firstRes.ok) return []

	const firstData = await firstRes.json()
	const total: number = firstData.total || 0
	const rows: T[] = Array.isArray(firstData.data) ? [...firstData.data] : []

	if (total > pageSize) {
		const starts: number[] = []
		for (let start = pageSize; start < total; start += pageSize) {
			starts.push(start)
		}

		const pageResults = await Promise.allSettled(
			starts.map((start) =>
				fetchNHLWithRetry(buildUrl(start), { next: { revalidate: 900 } }).then((res) =>
					res.ok ? res.json() : null,
				),
			),
		)

		for (const res of pageResults) {
			if (res.status === 'fulfilled' && Array.isArray(res.value?.data)) {
				rows.push(...res.value.data)
			}
		}
	}

	return rows
}

function getRecentDateWindow(): { startDateStr: string; endDateStr: string } {
	const { startDateStr: weekMonday } = DateService.getThisWeekRange()
	const [y, m, d] = weekMonday.split('-').map(Number)
	const endDate = new Date(Date.UTC(y, m - 1, d - 1)) // Sunday before this week
	const startDate = new Date(Date.UTC(y, m - 1, d - 22)) // 21-day recent window (~9-11 games)
	return {
		startDateStr: startDate.toISOString().slice(0, 10),
		endDateStr: endDate.toISOString().slice(0, 10),
	}
}

export async function fetchLeagueBulkSnapshot(): Promise<LeagueBulkSnapshot> {
	if (bulkSnapshotCache && Date.now() - bulkSnapshotCache.fetchedAt < BULK_CACHE_TTL_MS) {
		return bulkSnapshotCache.data
	}
	if (bulkSnapshotInFlight) {
		return bulkSnapshotInFlight
	}

	bulkSnapshotInFlight = (async () => {
		try {
			const season = DateService.getCurrentNHLSeason()
			const { startDateStr, endDateStr } = getRecentDateWindow()

			const seasonCayenne = `gameTypeId=2 and seasonId<=${season} and seasonId>=${season}`
			const recentCayenne = `gameDate<="${endDateStr} 23:59:59" and gameDate>="${startDateStr}" and gameTypeId=2`

			const skaterSort = [
				{ property: 'points', direction: 'DESC' },
				{ property: 'playerId', direction: 'ASC' },
			]
			const goalieSort = [
				{ property: 'wins', direction: 'DESC' },
				{ property: 'playerId', direction: 'ASC' },
			]

			const [seasonSkaters, seasonGoalies, recentSkaters, recentGoalies, realtimeById] = await Promise.all([
				fetchPaginatedStats<BulkSkaterRow>('skater/summary', skaterSort, seasonCayenne, false, false),
				fetchPaginatedStats<BulkGoalieRow>('goalie/summary', goalieSort, seasonCayenne, false, false),
				fetchPaginatedStats<BulkSkaterRow>('skater/summary', skaterSort, recentCayenne, true, true),
				fetchPaginatedStats<BulkGoalieRow>('goalie/summary', goalieSort, recentCayenne, true, true),
				NHLPlayerAPI.fetchAllSkaterRealtimeStats(season),
			])

			const skatersById = new Map<number, BulkSkaterRow>()
			const skatersByNormName = new Map<string, BulkSkaterRow[]>()
			for (const s of seasonSkaters) {
				if (!s?.playerId) continue
				skatersById.set(s.playerId, s)
				const key = normalizePlayerName(s.skaterFullName || '')
				const existing = skatersByNormName.get(key) ?? []
				existing.push(s)
				skatersByNormName.set(key, existing)
			}

			const goaliesById = new Map<number, BulkGoalieRow>()
			const goaliesByNormName = new Map<string, BulkGoalieRow[]>()
			for (const g of seasonGoalies) {
				if (!g?.playerId) continue
				goaliesById.set(g.playerId, g)
				const key = normalizePlayerName(g.goalieFullName || '')
				const existing = goaliesByNormName.get(key) ?? []
				existing.push(g)
				goaliesByNormName.set(key, existing)
			}

			const recentSkatersById = new Map<number, BulkSkaterRow>()
			for (const s of recentSkaters) {
				if (s?.playerId) recentSkatersById.set(s.playerId, s)
			}

			const recentGoaliesById = new Map<number, BulkGoalieRow>()
			for (const g of recentGoalies) {
				if (g?.playerId) recentGoaliesById.set(g.playerId, g)
			}

			const snapshot: LeagueBulkSnapshot = {
				season,
				skatersById,
				goaliesById,
				recentSkatersById,
				recentGoaliesById,
				realtimeById,
				skatersByNormName,
				goaliesByNormName,
			}

			bulkSnapshotCache = { fetchedAt: Date.now(), data: snapshot }
			return snapshot
		} finally {
			bulkSnapshotInFlight = null
		}
	})()

	return bulkSnapshotInFlight
}

export async function fetchWeeklyScheduleByTeam(weekOffset = 0): Promise<Map<string, Games>> {
	const { startDateStr, endDateStr } = DateService.getWeekRange(weekOffset)
	return fetchScheduleByDateRange(startDateStr, endDateStr, SCHEDULE_LIVE_CACHE_TTL_MS)
}

export async function fetchScheduleByDateRange(
	startDateStr: string,
	endDateStr: string,
	cacheTtlMs = 6 * 60 * 60 * 1000,
): Promise<Map<string, Games>> {
	const cacheKey = `${startDateStr}_${endDateStr}`
	const cached = weeklyScheduleCacheByWeek.get(cacheKey)
	if (cached && Date.now() - cached.fetchedAt < cacheTtlMs) {
		return cached.map
	}

	const existing = weeklyScheduleInFlightByWeek.get(cacheKey)
	if (existing) {
		return existing
	}

	const promise = (async () => {
		try {
			const res = await fetchNHLWithRetry(`${webApiBaseUrl}/schedule/${startDateStr}`, {
				cache: 'no-store',
			})
			const map = new Map<string, Games>()
			if (!res.ok) return map

			const data = await res.json()
			const gameWeek = Array.isArray(data.gameWeek) ? data.gameWeek : []

			for (const day of gameWeek) {
				const dateStr: string = day.date || ''
				if (dateStr < startDateStr || dateStr > endDateStr) continue

				const dayGames = Array.isArray(day.games) ? day.games : []
				for (const rawGame of dayGames) {
					if (rawGame.gameType !== 2) continue // Regular season only

					const homeAbbrev: string = rawGame.homeTeam?.abbrev || ''
					const awayAbbrev: string = rawGame.awayTeam?.abbrev || ''
					if (!homeAbbrev || !awayAbbrev) continue

					const game: Game = {
						id: String(rawGame.id),
						gameDate: dateStr,
						easternUTCOffset: rawGame.easternUTCOffset || '-05:00',
						startTimeUTC: rawGame.startTimeUTC || `${dateStr}T23:00:00Z`,
						gameState: rawGame.gameState,
						homeTeam: {
							abbrev: homeAbbrev,
							commonName: {
								default:
									rawGame.homeTeam?.commonName?.default ||
									rawGame.homeTeam?.placeName?.default ||
									homeAbbrev,
							},
							logo:
								rawGame.homeTeam?.logo ||
								`https://assets.nhle.com/logos/nhl/svg/${homeAbbrev}_light.svg`,
							darkLogo:
								rawGame.homeTeam?.darkLogo ||
								`https://assets.nhle.com/logos/nhl/svg/${homeAbbrev}_dark.svg`,
						},
						awayTeam: {
							abbrev: awayAbbrev,
							commonName: {
								default:
									rawGame.awayTeam?.commonName?.default ||
									rawGame.awayTeam?.placeName?.default ||
									awayAbbrev,
							},
							logo:
								rawGame.awayTeam?.logo ||
								`https://assets.nhle.com/logos/nhl/svg/${awayAbbrev}_light.svg`,
							darkLogo:
								rawGame.awayTeam?.darkLogo ||
								`https://assets.nhle.com/logos/nhl/svg/${awayAbbrev}_dark.svg`,
						},
					}

					const homeList = map.get(homeAbbrev) ?? []
					homeList.push(game)
					map.set(homeAbbrev, homeList)

					const awayList = map.get(awayAbbrev) ?? []
					awayList.push(game)
					map.set(awayAbbrev, awayList)
				}
			}

			weeklyScheduleCacheByWeek.set(cacheKey, { fetchedAt: Date.now(), map })
			return map
		} finally {
			weeklyScheduleInFlightByWeek.delete(cacheKey)
		}
	})()

	weeklyScheduleInFlightByWeek.set(cacheKey, promise)
	return promise
}

function matchPlayerInBulkMap<T extends { teamAbbrevs: string; positionCode?: string }>(
	byNormName: Map<string, T[]>,
	fullName: string,
	proTeamAbbrev: string,
	preferDefense?: boolean,
): T | null {
	const matchesPos = (p: T) =>
		preferDefense === undefined || p.positionCode === undefined
			? true
			: preferDefense
				? p.positionCode === 'D'
				: p.positionCode !== 'D'

	const normTarget = normalizePlayerName(fullName)
	const exactList = byNormName.get(normTarget)
	if (exactList && exactList.length > 0) {
		const exactTeamPos = exactList.find((p) => (p.teamAbbrevs || '').includes(proTeamAbbrev) && matchesPos(p))
		if (exactTeamPos) return exactTeamPos
		const teamMatch = exactList.find((p) => (p.teamAbbrevs || '').includes(proTeamAbbrev))
		if (teamMatch) return teamMatch
		const posMatch = exactList.find(matchesPos)
		return posMatch ?? exactList[0]
	}

	// Fuzzy match on last name + first initial + same NHL team (respecting D vs F to avoid Elias Pettersson collisions!)
	const targetParts = normTarget.split(' ')
	const targetLast = targetParts[targetParts.length - 1]
	const targetFirstInit = targetParts[0]?.[0]
	if (!targetLast || !targetFirstInit) return null

	let fallbackCandidate: T | null = null
	for (const [normKey, list] of byNormName.entries()) {
		const parts = normKey.split(' ')
		if (parts[parts.length - 1] === targetLast && parts[0]?.[0] === targetFirstInit) {
			const teamPosMatch = list.find((p) => (p.teamAbbrevs || '').includes(proTeamAbbrev) && matchesPos(p))
			if (teamPosMatch) return teamPosMatch
			if (!fallbackCandidate) {
				const teamMatch = list.find((p) => (p.teamAbbrevs || '').includes(proTeamAbbrev))
				if (teamMatch && preferDefense === undefined) fallbackCandidate = teamMatch
			}
		}
	}

	return fallbackCandidate
}

export function matchAndBuildBulkPlayer(
	snapshot: LeagueBulkSnapshot,
	fullName: string,
	proTeamAbbrev: string,
	isGoalie: boolean,
	isDefense?: boolean,
): {
	nhlPlayerId: number
	teamAbbrev: string
	playerProfile: PlayerProfile
	recentPerformance: GameLog[]
	realtimeStats: SkaterRealtimeStats | null
} | null {
	if (isGoalie) {
		const goalie = matchPlayerInBulkMap(snapshot.goaliesByNormName, fullName, proTeamAbbrev)
		if (!goalie) return null

		const teamAbbrev = getLatestTeamFromAbbrevs(goalie.teamAbbrevs, proTeamAbbrev)
		const nameParts = (goalie.goalieFullName || fullName).split(' ')
		const firstName = nameParts[0] || ''
		const lastName = nameParts.slice(1).join(' ') || goalie.lastName || ''

		const profile: GoalieProfile = {
			playerId: goalie.playerId,
			headshot: `https://assets.nhle.com/mugs/nhl/${snapshot.season}/${teamAbbrev}/${goalie.playerId}.png`,
			currentTeamAbbrev: teamAbbrev,
			firstName: { default: firstName },
			lastName: { default: lastName },
			teamLogo: `https://assets.nhle.com/logos/nhl/svg/${teamAbbrev}_light.svg`,
			sweaterNumber: 0,
			position: 'G',
			last5Games: [],
			fullTeamName: { default: teamAbbrev },
			teamCommonName: { default: teamAbbrev },
			seasonTotals: [
				{
					season: snapshot.season,
					leagueAbbrev: 'NHL',
					gameTypeId: 2,
					gamesPlayed: goalie.gamesPlayed,
					gamesStarted: goalie.gamesStarted,
					wins: goalie.wins,
					losses: goalie.losses,
					otLosses: goalie.otLosses,
					shutouts: goalie.shutouts,
					goalsAgainst: goalie.goalsAgainst,
					shotsAgainst: goalie.shotsAgainst,
					savePctg: goalie.savePct,
					goalsAgainstAvg: goalie.goalsAgainstAverage,
				},
			],
			featuredStats: {
				regularSeason: {
					subSeason: {
						gamesPlayed: goalie.gamesPlayed,
						goalsAgainstAvg: goalie.goalsAgainstAverage,
						losses: goalie.losses,
						otLosses: goalie.otLosses,
						savePctg: goalie.savePct,
						shutouts: goalie.shutouts,
						wins: goalie.wins,
					},
				},
			},
			careerTotals: {
				regularSeason: {
					assists: 0,
					gamesPlayed: goalie.gamesPlayed,
					gamesStarted: goalie.gamesStarted,
					goals: 0,
					goalsAgainst: goalie.goalsAgainst,
					goalsAgainstAvg: goalie.goalsAgainstAverage,
					losses: goalie.losses,
					otLosses: goalie.otLosses,
					pim: 0,
					savePctg: goalie.savePct,
					shotsAgainst: goalie.shotsAgainst,
					shutouts: goalie.shutouts,
					ties: 0,
					timeOnIce: 0,
					wins: goalie.wins,
				},
			},
		}

		const recentGoalie = snapshot.recentGoaliesById.get(goalie.playerId)
		const recentPerformance: GameLog[] = []
		if (recentGoalie && recentGoalie.gamesPlayed > 0) {
			const gp = recentGoalie.gamesPlayed
			const wins = Math.round(recentGoalie.wins)
			const otl = Math.round(recentGoalie.otLosses)
			const so = Math.round(recentGoalie.shutouts)
			for (let i = 0; i < gp; i++) {
				recentPerformance.push({
					gameId: `recent-${goalie.playerId}-${i}`,
					teamAbbrev,
					gameDate: '',
					goals: 0,
					assists: 0,
					commonName: { default: teamAbbrev },
					opponentCommonName: { default: '' },
					points: 0,
					plusMinus: 0,
					powerPlayGoals: 0,
					powerPlayPoints: 0,
					gameWinningGoals: 0,
					otGoals: 0,
					shots: 0,
					shifts: 0,
					shorthandedGoals: 0,
					shorthandedPoints: 0,
					opponentAbbrev: '',
					pim: 0,
					toi: '60:00',
					homeRoadFlag: 'H',
					gameTypeId: 2,
					decision: i < wins ? 'W' : i < wins + otl ? 'O' : 'L',
					shotsAgainst: recentGoalie.shotsAgainst / gp,
					goalsAgainst: recentGoalie.goalsAgainst / gp,
					savePctg: recentGoalie.savePct,
					shutouts: i < so ? 1 : 0,
				})
			}
		}

		return {
			nhlPlayerId: goalie.playerId,
			teamAbbrev,
			playerProfile: profile,
			recentPerformance,
			realtimeStats: null,
		}
	}

	const skater = matchPlayerInBulkMap(snapshot.skatersByNormName, fullName, proTeamAbbrev, isDefense)
	if (!skater) return null

	const teamAbbrev = getLatestTeamFromAbbrevs(skater.teamAbbrevs, proTeamAbbrev)
	const nameParts = (skater.skaterFullName || fullName).split(' ')
	const firstName = nameParts[0] || ''
	const lastName = nameParts.slice(1).join(' ') || skater.lastName || ''

	const seasonStatsBlock = {
		assists: skater.assists || 0,
		gamesPlayed: skater.gamesPlayed || 0,
		goals: skater.goals || 0,
		points: skater.points || 0,
		plusMinus: skater.plusMinus || 0,
		pim: skater.penaltyMinutes || 0,
		shots: skater.shots || 0,
		powerPlayGoals: skater.ppGoals || 0,
		powerPlayPoints: skater.ppPoints || 0,
		shootingPctg: skater.shootingPct || 0,
		shorthandedGoals: skater.shGoals || 0,
		shorthandedPoints: skater.shPoints || 0,
	}

	const profile: SkaterProfile = {
		playerId: skater.playerId,
		headshot: `https://assets.nhle.com/mugs/nhl/${snapshot.season}/${teamAbbrev}/${skater.playerId}.png`,
		currentTeamAbbrev: teamAbbrev,
		firstName: { default: firstName },
		lastName: { default: lastName },
		teamLogo: `https://assets.nhle.com/logos/nhl/svg/${teamAbbrev}_light.svg`,
		sweaterNumber: 0,
		position: skater.positionCode || 'F',
		last5Games: [],
		fullTeamName: { default: teamAbbrev },
		teamCommonName: { default: teamAbbrev },
		featuredStats: {
			regularSeason: {
				subSeason: seasonStatsBlock,
			},
		},
		careerTotals: {
			regularSeason: seasonStatsBlock,
			subSeason: seasonStatsBlock,
		},
	}

	const recentSkater = snapshot.recentSkatersById.get(skater.playerId)
	const recentPerformance: GameLog[] = []
	if (recentSkater && recentSkater.gamesPlayed > 0) {
		const gp = recentSkater.gamesPlayed
		const avgToi = secondsToToiString(recentSkater.timeOnIcePerGame)
		recentPerformance.push({
			gameId: `recent-${skater.playerId}`,
			teamAbbrev,
			gameDate: '',
			goals: (recentSkater.goals || 0) / gp,
			assists: (recentSkater.assists || 0) / gp,
			commonName: { default: teamAbbrev },
			opponentCommonName: { default: '' },
			points: (recentSkater.points || 0) / gp,
			plusMinus: (recentSkater.plusMinus || 0) / gp,
			powerPlayGoals: (recentSkater.ppGoals || 0) / gp,
			powerPlayPoints: (recentSkater.ppPoints || 0) / gp,
			gameWinningGoals: 0,
			otGoals: 0,
			shots: (recentSkater.shots || 0) / gp,
			shifts: 0,
			shorthandedGoals: (recentSkater.shGoals || 0) / gp,
			shorthandedPoints: (recentSkater.shPoints || 0) / gp,
			opponentAbbrev: '',
			pim: (recentSkater.penaltyMinutes || 0) / gp,
			toi: avgToi,
			homeRoadFlag: 'H',
			gameTypeId: 2,
			decision: '',
			shotsAgainst: 0,
			goalsAgainst: 0,
			savePctg: 0,
			shutouts: 0,
		})
	}

	const realtimeStats = snapshot.realtimeById.get(skater.playerId) ?? null

	return {
		nhlPlayerId: skater.playerId,
		teamAbbrev,
		playerProfile: profile,
		recentPerformance,
		realtimeStats,
	}
}
