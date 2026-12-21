import {
	Games,
	GameLog,
	PlayerSearchResults,
	NHLSeason,
	PlayerSearch,
	GameLogs,
	PlayerProfile,
	GoalieSeasonTotals,
	SkaterSeasonTotals,
	GoalieProfile,
	SkaterProfile,
	SkaterRealtimeStats,
} from './nhl-player.types'
import { GameFilteringService } from '../../../../utils/game-filtering.util'
import { DateService } from '../../../../utils/date.util'

const baseUrl = 'https://api-web.nhle.com/v1'
const statsApiBaseUrl = 'https://api.nhle.com/stats/rest/en'
const CURRENT_DATA_REVALIDATE_SECONDS = 300 // 5 minutes for live season stats
const SCHEDULE_REVALIDATE_SECONDS = 900 // 15 minutes for season schedules
const REALTIME_REVALIDATE_SECONDS = 900 // 15 minutes for hits/blocks realtime map
const HISTORICAL_SEASON_REVALIDATE_SECONDS = 604800 // 7 days for completed past seasons

const PLAYER_CACHE_TTL_MS = 10 * 60 * 1000 // 10 minutes
const SCHEDULE_CACHE_TTL_MS = 15 * 60 * 1000 // 15 minutes

// Global concurrency limiter so simultaneous team/roster loads never burst-trigger NHL 429s
const MAX_CONCURRENT_NHL_REQUESTS = 6
let activeNHLRequests = 0
const nhlWaitQueue: Array<() => void> = []

function acquireNHLSlot(): Promise<void> {
	if (activeNHLRequests < MAX_CONCURRENT_NHL_REQUESTS) {
		activeNHLRequests++
		return Promise.resolve()
	}
	return new Promise((resolve) => {
		nhlWaitQueue.push(() => {
			activeNHLRequests++
			resolve()
		})
	})
}

function releaseNHLSlot() {
	activeNHLRequests = Math.max(0, activeNHLRequests - 1)
	const next = nhlWaitQueue.shift()
	if (next) next()
}

export async function fetchNHLWithRetry(url: string, init?: RequestInit & { next?: { revalidate?: number } }): Promise<Response> {
	const retryDelays = [400, 900, 1800]
	let lastResponse: Response | null = null

	for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
		await acquireNHLSlot()
		let response: Response
		try {
			response = await fetch(url, init)
		} catch (err) {
			releaseNHLSlot()
			if (attempt < retryDelays.length) {
				await new Promise((r) => setTimeout(r, retryDelays[attempt]))
				continue
			}
			throw err
		}
		releaseNHLSlot()

		if (response.ok) {
			return response
		}

		lastResponse = response
		if ((response.status === 429 || response.status >= 500) && attempt < retryDelays.length) {
			const retryAfterHeader = response.headers.get('retry-after')
			const retryAfterMs = retryAfterHeader ? Number(retryAfterHeader) * 1000 : NaN
			const delayMs =
				!Number.isNaN(retryAfterMs) && retryAfterMs > 0
					? Math.min(retryAfterMs, 4000)
					: retryDelays[attempt] + Math.floor(Math.random() * 150)
			await new Promise((r) => setTimeout(r, delayMs))
			continue
		}

		return response
	}

	return lastResponse!
}

// In-memory TTL caches + in-flight deduplication
const playerProfileCache = new Map<number, { fetchedAt: number; data: PlayerProfile }>()
const playerProfileInFlight = new Map<number, Promise<PlayerProfile>>()

const recentGamesCache = new Map<number, { fetchedAt: number; data: GameLogs }>()
const recentGamesInFlight = new Map<number, Promise<GameLogs>>()

const weekScheduleCache = new Map<string, { fetchedAt: number; data: Games }>()
const weekScheduleInFlight = new Map<string, Promise<Games>>()

let realtimeCache: { season: string; fetchedAt: number; map: Map<number, SkaterRealtimeStats> } | null = null
let realtimeInFlight: Promise<Map<number, SkaterRealtimeStats>> | null = null

export type CareerStatsResult =
	| {
			position: 'Skater'
			stats: { [teamAbbrev: string]: SkaterSeasonTotals }
			currentSeasonGameLogs: GameLogs
	  }
	| {
			position: 'Goalie'
			stats: { [teamAbbrev: string]: GoalieSeasonTotals }
			currentSeasonGameLogs: GameLogs
	  }

class NHLPlayerAPIPrototype {
	// Fetch Player's landing profile & career stats (cached + deduplicated + rate-limit safe)
	async fetchPlayerStats(playerId: number): Promise<PlayerProfile> {
		const cached = playerProfileCache.get(playerId)
		if (cached && Date.now() - cached.fetchedAt < PLAYER_CACHE_TTL_MS) {
			return cached.data
		}

		const existingPromise = playerProfileInFlight.get(playerId)
		if (existingPromise) {
			return existingPromise
		}

		const promise = (async () => {
			try {
				const response = await fetchNHLWithRetry(`${baseUrl}/player/${playerId}/landing`, {
					next: { revalidate: CURRENT_DATA_REVALIDATE_SECONDS },
				})
				if (!response.ok) {
					throw new Error(`Failed to fetch player stats (${response.status})`)
				}
				const data = await response.json()
				const profile: PlayerProfile = data.position === 'G' ? (data as GoalieProfile) : (data as SkaterProfile)
				playerProfileCache.set(playerId, { fetchedAt: Date.now(), data: profile })
				return profile
			} finally {
				playerProfileInFlight.delete(playerId)
			}
		})()

		playerProfileInFlight.set(playerId, promise)
		return promise
	}

	async fetchMultiplePlayerStats(playerIds: number[]): Promise<PlayerProfile[]> {
		const results = await Promise.allSettled(playerIds.map((id) => this.fetchPlayerStats(id)))
		return results
			.filter((result): result is PromiseFulfilledResult<PlayerProfile> => result.status === 'fulfilled')
			.map((result) => result.value)
	}

	async searchForPlayer(query: string): Promise<PlayerSearchResults> {
		const trimmed = query.trim()
		if (!trimmed) return []

		const response = await fetchNHLWithRetry(
			`https://search.d3.nhle.com/api/v1/search/player?culture=en-us&limit=20&q=${encodeURIComponent(trimmed)}`,
		)
		if (!response.ok) throw new Error(`Failed to search (${response.status})`)

		const searchObject = await response.json()

		const filteredResults = searchObject.filter(
			(filteredResult: PlayerSearch) =>
				filteredResult.teamAbbrev !== null && filteredResult.sweaterNumber !== null,
		)
		return filteredResults
	}

	async fetchWeekUpcomingGames(abbrev: string): Promise<Games> {
		if (!abbrev) return []

		const cached = weekScheduleCache.get(abbrev)
		if (cached && Date.now() - cached.fetchedAt < SCHEDULE_CACHE_TTL_MS) {
			return cached.data
		}

		const existingPromise = weekScheduleInFlight.get(abbrev)
		if (existingPromise) {
			return existingPromise
		}

		const promise = (async () => {
			try {
				const scheduleResponse = await fetchNHLWithRetry(`${baseUrl}/club-schedule-season/${abbrev}/now`, {
					next: { revalidate: SCHEDULE_REVALIDATE_SECONDS },
				})
				if (!scheduleResponse.ok) throw new Error(`Failed to fetch schedule (${scheduleResponse.status})`)
				const scheduleData = await scheduleResponse.json()
				const games = GameFilteringService.filterGamesForWeek(scheduleData.games || [])
				weekScheduleCache.set(abbrev, { fetchedAt: Date.now(), data: games })
				return games
			} finally {
				weekScheduleInFlight.delete(abbrev)
			}
		})()

		weekScheduleInFlight.set(abbrev, promise)
		return promise
	}

	async fetchCareerStatsVsTeams(
		playerId: number,
		gameType: number,
		existingProfile?: PlayerProfile,
	): Promise<CareerStatsResult> {
		const leagueAbbrev = 'NHL'
		const gameTypeId = 2

		const playerFullStats = existingProfile ?? (await this.fetchPlayerStats(playerId))
		const isGoalie = playerFullStats.position === 'G'

		// Deduplicate NHL regular seasons (players traded mid-season appear multiple times in seasonTotals)
		const uniqueSeasons = Array.from(
			new Set(
				(playerFullStats.seasonTotals ?? [])
					.filter((season: NHLSeason) => season.leagueAbbrev === leagueAbbrev && season.gameTypeId === gameTypeId)
					.map((season: NHLSeason) => String(season.season)),
			),
		).sort()

		const currentSeason = DateService.getCurrentNHLSeason()
		const statsByTeam: { [teamAbbrev: string]: SkaterSeasonTotals | GoalieSeasonTotals } = {}

		const seasonResults = await Promise.allSettled(
			uniqueSeasons.map(async (season) => {
				const isCurrentSeason = season === currentSeason
				const response = await fetchNHLWithRetry(`${baseUrl}/player/${playerId}/game-log/${season}/${gameType}`, {
					next: {
						revalidate: isCurrentSeason
							? CURRENT_DATA_REVALIDATE_SECONDS
							: HISTORICAL_SEASON_REVALIDATE_SECONDS,
					},
				})
				if (!response.ok) {
					throw new Error(`Failed to fetch player game log for season ${season}`)
				}
				const data = await response.json()
				return { season, gameLogs: (data.gameLog ?? []) as GameLog[] }
			}),
		)

		let currentSeasonGameLogs: GameLogs = []

		for (const result of seasonResults) {
			if (result.status !== 'fulfilled') continue

			const { season, gameLogs } = result.value
			const filteredGameLogs = GameFilteringService.excludeGamesFromThisWeek(gameLogs)

			if (season === currentSeason) {
				currentSeasonGameLogs = filteredGameLogs
			}

			for (const game of filteredGameLogs) {
				const opponentAbbrev = game.opponentAbbrev
				if (!opponentAbbrev) continue

				if (!statsByTeam[opponentAbbrev]) {
					statsByTeam[opponentAbbrev] = isGoalie
						? {
								gamesPlayed: 0,
								wins: 0,
								losses: 0,
								otLosses: 0,
								shutOuts: 0,
								goalsAgainst: 0,
								saves: 0,
								savePctg: 0,
							}
						: {
								gamesPlayed: 0,
								goals: 0,
								assists: 0,
								points: 0,
								shots: 0,
								pim: 0,
								plusMinus: 0,
								powerPlayPoints: 0,
								shorthandedGoals: 0,
								shorthandedPoints: 0,
								shorthandedAssists: 0,
							}
				}

				if (isGoalie) {
					const goalieStats = statsByTeam[opponentAbbrev] as GoalieSeasonTotals
					const goalsAgainst = game.goalsAgainst || 0
					const saves = Math.max(0, (game.shotsAgainst || 0) - goalsAgainst)

					goalieStats.gamesPlayed += 1
					goalieStats.wins += game.decision === 'W' ? 1 : 0
					goalieStats.losses += game.decision === 'L' ? 1 : 0
					goalieStats.otLosses += game.decision === 'O' ? 1 : 0
					goalieStats.shutOuts += game.shutouts ? 1 : 0
					goalieStats.goalsAgainst += goalsAgainst
					goalieStats.saves += saves

					const totalShots = goalieStats.saves + goalieStats.goalsAgainst
					goalieStats.savePctg = totalShots > 0 ? goalieStats.saves / totalShots : 0
				} else {
					const skaterStats = statsByTeam[opponentAbbrev] as SkaterSeasonTotals
					const shGoals = game.shorthandedGoals || 0
					const shPoints = game.shorthandedPoints || 0

					skaterStats.gamesPlayed += 1
					skaterStats.goals += game.goals || 0
					skaterStats.assists += game.assists || 0
					skaterStats.points += game.points || 0
					skaterStats.shots += game.shots || 0
					skaterStats.pim += game.pim || 0
					skaterStats.plusMinus += game.plusMinus || 0
					skaterStats.powerPlayPoints += game.powerPlayPoints || 0
					skaterStats.shorthandedGoals += shGoals
					skaterStats.shorthandedPoints += shPoints
					skaterStats.shorthandedAssists += Math.max(0, shPoints - shGoals)
				}
			}
		}

		return isGoalie
			? {
					position: 'Goalie',
					stats: statsByTeam as { [teamAbbrev: string]: GoalieSeasonTotals },
					currentSeasonGameLogs,
				}
			: {
					position: 'Skater',
					stats: statsByTeam as { [teamAbbrev: string]: SkaterSeasonTotals },
					currentSeasonGameLogs,
				}
	}

	async fetchRecentGames(playerId: number, numGames?: number): Promise<GameLogs> {
		let allFilteredLogs: GameLogs
		const cached = recentGamesCache.get(playerId)

		if (cached && Date.now() - cached.fetchedAt < PLAYER_CACHE_TTL_MS) {
			allFilteredLogs = cached.data
		} else {
			let promise = recentGamesInFlight.get(playerId)
			if (!promise) {
				promise = (async () => {
					try {
						const response = await fetchNHLWithRetry(`${baseUrl}/player/${playerId}/game-log/now`, {
							next: { revalidate: CURRENT_DATA_REVALIDATE_SECONDS },
						})
						if (!response.ok) {
							return []
						}
						const data = await response.json()
						const gameLogs: GameLogs = data.gameLog ?? []
						const filtered = GameFilteringService.excludeGamesFromThisWeek(gameLogs)
						recentGamesCache.set(playerId, { fetchedAt: Date.now(), data: filtered })
						return filtered
					} finally {
						recentGamesInFlight.delete(playerId)
					}
				})()
				recentGamesInFlight.set(playerId, promise)
			}
			allFilteredLogs = await promise
		}

		if (numGames !== null && numGames !== undefined && numGames > 0) {
			return allFilteredLogs.slice(0, numGames)
		}

		return allFilteredLogs
	}

	async fetchAllSkaterRealtimeStats(seasonInput?: string): Promise<Map<number, SkaterRealtimeStats>> {
		const season = seasonInput || DateService.getCurrentNHLSeason()
		const now = Date.now()

		if (
			realtimeCache &&
			realtimeCache.season === season &&
			now - realtimeCache.fetchedAt < REALTIME_REVALIDATE_SECONDS * 1000
		) {
			return realtimeCache.map
		}

		if (realtimeInFlight) {
			return realtimeInFlight
		}

		realtimeInFlight = (async () => {
			try {
				const sortParam = encodeURIComponent(
					JSON.stringify([
						{ property: 'hits', direction: 'DESC' },
						{ property: 'playerId', direction: 'ASC' },
					]),
				)
				const factParam = encodeURIComponent('gamesPlayed>=1')
				const cayenneParam = encodeURIComponent(`gameTypeId=2 and seasonId<=${season} and seasonId>=${season}`)
				const pageSize = 100

				const buildUrl = (start: number) =>
					`${statsApiBaseUrl}/skater/realtime?isAggregate=false&isGame=false&sort=${sortParam}&start=${start}&limit=${pageSize}&factCayenneExp=${factParam}&cayenneExp=${cayenneParam}`

				const firstRes = await fetchNHLWithRetry(buildUrl(0), {
					next: { revalidate: REALTIME_REVALIDATE_SECONDS },
				})
				if (!firstRes.ok) {
					return new Map<number, SkaterRealtimeStats>()
				}

				const firstData = await firstRes.json()
				const total: number = firstData.total || 0
				const allRows: Array<{
					playerId: number
					gamesPlayed: number
					hits: number
					blockedShots: number
					timeOnIcePerGame: number
				}> = Array.isArray(firstData.data) ? [...firstData.data] : []

				if (total > pageSize) {
					const starts: number[] = []
					for (let start = pageSize; start < total; start += pageSize) {
						starts.push(start)
					}

					const pageResults = await Promise.allSettled(
						starts.map((start) =>
							fetchNHLWithRetry(buildUrl(start), {
								next: { revalidate: REALTIME_REVALIDATE_SECONDS },
							}).then((res) => (res.ok ? res.json() : null)),
						),
					)

					for (const res of pageResults) {
						if (res.status === 'fulfilled' && Array.isArray(res.value?.data)) {
							allRows.push(...res.value.data)
						}
					}
				}

				const map = new Map<number, SkaterRealtimeStats>()
				for (const row of allRows) {
					if (!row?.playerId) continue
					map.set(row.playerId, {
						playerId: row.playerId,
						gamesPlayed: row.gamesPlayed || 0,
						hits: row.hits || 0,
						blockedShots: row.blockedShots || 0,
						timeOnIcePerGame: row.timeOnIcePerGame || 0,
					})
				}

				realtimeCache = { season, fetchedAt: Date.now(), map }
				return map
			} catch (error) {
				console.error('Failed to fetch skater realtime stats:', error)
				return realtimeCache?.map ?? new Map<number, SkaterRealtimeStats>()
			} finally {
				realtimeInFlight = null
			}
		})()

		return realtimeInFlight
	}

	async fetchSkaterRealtimeStats(playerId: number): Promise<SkaterRealtimeStats | null> {
		const map = await this.fetchAllSkaterRealtimeStats()
		return map.get(playerId) ?? null
	}
}

export const NHLPlayerAPI = new NHLPlayerAPIPrototype()
