import { DateService } from '@/app/utils/date.util'
import { NHLPlayerAPI, fetchNHLWithRetry } from '../nhl/nhl-player.api'
import { DEFAULT_SCORING_SETTINGS, ScoringSettings } from '@/app/lib/config'
import { ESPNCredentialsInput, ESPNFreeAgentRaw, ESPNRosterPlayerRaw, ESPNTeamSummary } from './espn.types'

// Official ESPN Fantasy Hockey proTeamId -> NHL API 3-letter team abbreviation
export const ESPN_PRO_TEAM_TO_NHL_ABBREV: Record<number, string> = {
	0: 'FA',
	1: 'BOS',
	2: 'BUF',
	3: 'CGY',
	4: 'CHI',
	5: 'DET',
	6: 'EDM',
	7: 'CAR',
	8: 'LAK',
	9: 'DAL',
	10: 'MTL',
	11: 'NJD',
	12: 'NYI',
	13: 'NYR',
	14: 'OTT',
	15: 'PHI',
	16: 'PIT',
	17: 'COL',
	18: 'SJS',
	19: 'STL',
	20: 'TBL',
	21: 'TOR',
	22: 'VAN',
	23: 'WSH',
	25: 'ANA',
	26: 'FLA',
	27: 'NSH',
	28: 'WPG',
	29: 'CBJ',
	30: 'MIN',
	37: 'VGK',
	124292: 'SEA',
	129764: 'UTA',
}

export const ESPN_LINEUP_SLOT_LABELS: Record<number, string> = {
	0: 'C',
	1: 'LW',
	2: 'RW',
	3: 'F',
	4: 'D',
	5: 'G',
	6: 'UTIL',
	7: 'BE',
	8: 'IR',
	9: 'IR+',
}

export const ESPN_POSITION_LABELS: Record<number, string> = {
	1: 'C',
	2: 'LW',
	3: 'RW',
	4: 'D',
	5: 'G',
}

export const SLOT_SORT_ORDER: Record<number, number> = {
	0: 1,
	1: 2,
	2: 3,
	3: 4,
	4: 5,
	6: 6,
	5: 7,
	7: 8,
	8: 9,
	9: 10,
}

// Server-side caches for matching ESPN player names + NHL team -> NHL playerId
const nhlPlayerMatchCache = new Map<string, { playerId: number; teamAbbrev: string }>()
const dailyScoringPointsCache = new Map<string, { fetchedAt: number; teamPlayerPoints: Map<number, Map<number, number>> }>()
const DAILY_SCORING_TTL_MS = 10 * 60 * 1000 // 10 minutes for completed past scoring days
const teamRosterCache = new Map<
	string,
	{ fetchedAt: number; players: Array<{ id: number; fullName: string; normName: string; positionCode: string }> }
>()
const TEAM_ROSTER_TTL_MS = 60 * 60 * 1000 // 1 hour

function normalizeName(name: string): string {
	return name
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
}

const teamRosterInFlight = new Map<
	string,
	Promise<Array<{ id: number; fullName: string; normName: string; positionCode: string }>>
>()

async function getTeamRosterPlayers(teamAbbrev: string) {
	const cached = teamRosterCache.get(teamAbbrev)
	if (cached && Date.now() - cached.fetchedAt < TEAM_ROSTER_TTL_MS) {
		return cached.players
	}

	const existing = teamRosterInFlight.get(teamAbbrev)
	if (existing) {
		return existing
	}

	const promise = (async () => {
		try {
			const res = await fetchNHLWithRetry(`https://api-web.nhle.com/v1/roster/${teamAbbrev}/current`, {
				next: { revalidate: 3600 },
			})
			if (!res.ok) return []
			const data = await res.json()
			const rawList = [...(data.forwards ?? []), ...(data.defensemen ?? []), ...(data.goalies ?? [])]
			const players = rawList.map(
				(p: {
					id: number
					firstName?: { default?: string }
					lastName?: { default?: string }
					positionCode?: string
				}) => {
					const fullName = `${p.firstName?.default || ''} ${p.lastName?.default || ''}`.trim()
					return {
						id: p.id,
						fullName,
						normName: normalizeName(fullName),
						positionCode: p.positionCode || '',
					}
				},
			)
			teamRosterCache.set(teamAbbrev, { fetchedAt: Date.now(), players })
			return players
		} catch {
			return []
		} finally {
			teamRosterInFlight.delete(teamAbbrev)
		}
	})()

	teamRosterInFlight.set(teamAbbrev, promise)
	return promise
}

export function getESPNSeasonYear(): number {
	const nhlSeason = DateService.getCurrentNHLSeason() // e.g. '20262027'
	return Number(nhlSeason.slice(4)) // e.g. 2027
}

export function parseESPNScoringItems(
	scoringItems?: Array<{ statId: number; points: number }>,
): ScoringSettings | null {
	if (!Array.isArray(scoringItems) || scoringItems.length === 0) return null

	const map = new Map<number, number>()
	for (const item of scoringItems) {
		map.set(item.statId, item.points)
	}

	return {
		skater: {
			goal: map.get(13) ?? DEFAULT_SCORING_SETTINGS.skater.goal,
			assist: map.get(14) ?? DEFAULT_SCORING_SETTINGS.skater.assist,
			plusMinus: map.get(15) ?? DEFAULT_SCORING_SETTINGS.skater.plusMinus,
			pim: map.get(17) ?? DEFAULT_SCORING_SETTINGS.skater.pim,
			powerPlayPoint: map.get(18) ?? map.get(19) ?? DEFAULT_SCORING_SETTINGS.skater.powerPlayPoint,
			shorthandedGoal: map.get(20) ?? DEFAULT_SCORING_SETTINGS.skater.shorthandedGoal,
			shorthandedAssist: map.get(21) ?? DEFAULT_SCORING_SETTINGS.skater.shorthandedAssist,
			shot: map.get(29) ?? DEFAULT_SCORING_SETTINGS.skater.shot,
			hit: map.get(31) ?? DEFAULT_SCORING_SETTINGS.skater.hit,
			blockedShot: map.get(32) ?? DEFAULT_SCORING_SETTINGS.skater.blockedShot,
			defensemanPointBonus: map.get(33) ?? DEFAULT_SCORING_SETTINGS.skater.defensemanPointBonus,
		},
		goalie: {
			win: map.get(1) ?? DEFAULT_SCORING_SETTINGS.goalie.win,
			goalsAgainst: map.get(4) ?? DEFAULT_SCORING_SETTINGS.goalie.goalsAgainst,
			save: map.get(6) ?? DEFAULT_SCORING_SETTINGS.goalie.save,
			shutout: map.get(7) ?? DEFAULT_SCORING_SETTINGS.goalie.shutout,
			otLoss: map.get(9) ?? DEFAULT_SCORING_SETTINGS.goalie.otLoss,
		},
	}
}

export async function resolveNHLPlayer(
	fullName: string,
	proTeamAbbrev: string,
	isGoalie: boolean,
): Promise<{ playerId: number; teamAbbrev: string } | null> {
	const normTarget = normalizeName(fullName)
	const cacheKey = `${normTarget}|${proTeamAbbrev}|${isGoalie ? 'G' : 'S'}`

	const cached = nhlPlayerMatchCache.get(cacheKey)
	if (cached) {
		return cached
	}

	// 1. Fast, rate-limit-free lookup against cached NHL team roster
	if (proTeamAbbrev && proTeamAbbrev !== 'FA') {
		const rosterPlayers = await getTeamRosterPlayers(proTeamAbbrev)
		const exactRosterMatch = rosterPlayers.find((p) => p.normName === normTarget)
		if (exactRosterMatch) {
			const match = { playerId: exactRosterMatch.id, teamAbbrev: proTeamAbbrev }
			nhlPlayerMatchCache.set(cacheKey, match)
			return match
		}

		// Also check last-name + first-initial on the same NHL team (handles nicknames like Mitch/Mitchell, Matt/Matthew)
		const targetParts = normTarget.split(' ')
		const targetLast = targetParts[targetParts.length - 1]
		const targetFirstInit = targetParts[0]?.[0]
		const fuzzyRosterMatch = rosterPlayers.find((p) => {
			const parts = p.normName.split(' ')
			return (
				parts[parts.length - 1] === targetLast &&
				parts[0]?.[0] === targetFirstInit &&
				(p.positionCode === 'G') === isGoalie
			)
		})
		if (fuzzyRosterMatch) {
			const match = { playerId: fuzzyRosterMatch.id, teamAbbrev: proTeamAbbrev }
			nhlPlayerMatchCache.set(cacheKey, match)
			return match
		}
	}

	// 2. Fallback to NHL search API (for IR / recently traded / minor-league call-ups) with one retry
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const results = await NHLPlayerAPI.searchForPlayer(fullName)
			const best = pickBestMatch(results, normTarget, proTeamAbbrev, isGoalie)
			if (best) {
				nhlPlayerMatchCache.set(cacheKey, best)
				return best
			}

			const parts = fullName.trim().split(/\s+/)
			const lastName = parts[parts.length - 1]
			if (lastName) {
				const fallbackResults = await NHLPlayerAPI.searchForPlayer(lastName)
				const matchedFallback = pickBestMatch(fallbackResults, normTarget, proTeamAbbrev, isGoalie)
				if (matchedFallback) {
					nhlPlayerMatchCache.set(cacheKey, matchedFallback)
					return matchedFallback
				}
			}
			return null
		} catch (error) {
			if (attempt === 0) {
				await new Promise((r) => setTimeout(r, 250))
				continue
			}
			console.error(`Failed to resolve NHL player for ${fullName}:`, error)
			return null
		}
	}

	return null
}

function pickBestMatch(
	results: Array<{ playerId: number | string; name: string; positionCode: string; teamAbbrev: string; lastTeamAbbrev: string }>,
	normTarget: string,
	proTeamAbbrev: string,
	isGoalie: boolean,
): { playerId: number; teamAbbrev: string } | null {
	if (!results || results.length === 0) return null

	let bestMatch: { playerId: number; teamAbbrev: string; score: number } | null = null

	for (const r of results) {
		const normCandidate = normalizeName(r.name)
		const team = r.teamAbbrev || r.lastTeamAbbrev || ''
		const candidateIsGoalie = r.positionCode === 'G'

		let score = 0
		if (normCandidate === normTarget) score += 100
		else if (normCandidate.includes(normTarget) || normTarget.includes(normCandidate)) score += 50
		else {
			// Check last-name + first-initial match
			const tParts = normTarget.split(' ')
			const cParts = normCandidate.split(' ')
			if (tParts[tParts.length - 1] === cParts[cParts.length - 1]) {
				score += 30
				if (tParts[0]?.[0] === cParts[0]?.[0]) score += 20
			}
		}

		if (team && team === proTeamAbbrev) score += 40
		if (candidateIsGoalie === isGoalie) score += 15

		if (score >= 45 && (!bestMatch || score > bestMatch.score)) {
			bestMatch = {
				playerId: Number(r.playerId),
				teamAbbrev: team || proTeamAbbrev,
				score,
			}
		}
	}

	return bestMatch ? { playerId: bestMatch.playerId, teamAbbrev: bestMatch.teamAbbrev } : null
}

interface ESPNRawRosterEntry {
	lineupSlotId: number
	playerId: number
	playerPoolEntry?: {
		keeperValue?: number
		player?: {
			id: number
			fullName: string
			firstName: string
			lastName: string
			proTeamId: number
			defaultPositionId: number
			eligibleSlots?: number[]
			injuryStatus?: string
			injured?: boolean
		}
	}
}

interface ESPNRawTeam {
	id: number
	name?: string
	location?: string
	nickname?: string
	abbrev?: string
	owners?: string[]
	playoffSeed?: number
	record?: {
		overall?: {
			wins: number
			losses: number
			ties: number
			percentage?: number
			gamesBack?: number
			pointsFor?: number
			pointsAgainst?: number
			streakType?: string
			streakLength?: number
		}
	}
	roster?: {
		entries?: ESPNRawRosterEntry[]
	}
}

interface ESPNRawMatchupSide {
	teamId: number
	totalPoints?: number
	totalPointsLive?: number
	pointsByScoringPeriod?: Record<string, number>
	rosterForCurrentScoringPeriod?: {
		entries?: Array<{
			playerId: number
			lineupSlotId?: number
			playerPoolEntry?: {
				appliedStatTotal?: number
			}
		}>
	}
	rosterForMatchupPeriod?: {
		entries?: Array<{
			playerId: number
			playerPoolEntry?: {
				appliedStatTotal?: number
			}
		}>
	}
}

interface ESPNRawScheduleItem {
	id: number
	matchupPeriodId: number
	home?: ESPNRawMatchupSide
	away?: ESPNRawMatchupSide
}

interface ESPNRawLeagueResponse {
	seasonId: number
	scoringPeriodId: number
	status?: {
		currentMatchupPeriod?: number
		finalScoringPeriod?: number
	}
	settings?: {
		name?: string
		scheduleSettings?: {
			playoffTeamCount?: number
			matchupPeriodCount?: number
			playoffMatchupPeriodLength?: number
			matchupPeriods?: Record<string, number[]>
		}
		rosterSettings?: {
			lineupSlotCounts?: Record<string, number>
		}
		scoringSettings?: {
			scoringItems?: Array<{ statId: number; points: number }>
		}
	}
	teams?: ESPNRawTeam[]
	schedule?: ESPNRawScheduleItem[]
}

export async function fetchESPNLeagueData(input: ESPNCredentialsInput = {}) {
	const leagueId = (input.leagueId || process.env.ESPN_LEAGUE_ID || '').trim()
	const swid = (input.swid || process.env.ESPN_SWID || '').trim()
	const espnS2 = (input.espnS2 || process.env.ESPN_S2 || '').trim()
	const season = input.season || getESPNSeasonYear()
	const usingEnvCredentials = !input.leagueId && Boolean(process.env.ESPN_LEAGUE_ID)

	if (!leagueId) {
		throw new Error('ESPN League ID is required. Connect your league or set ESPN_LEAGUE_ID in .env.local.')
	}

	const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/fhl/seasons/${season}/segments/0/leagues/${encodeURIComponent(leagueId)}?view=mTeam&view=mRoster&view=mMatchup&view=mMatchupScore&view=mSettings`

	const headers: Record<string, string> = {
		Accept: 'application/json',
	}
	if (swid && espnS2) {
		const formattedSwid = swid.startsWith('{') ? swid : `{${swid}}`
		headers.Cookie = `SWID=${formattedSwid}; espn_s2=${espnS2}`
	}

	const response = await fetch(url, {
		headers,
		cache: 'no-store',
	})

	if (response.status === 401 || response.status === 403) {
		throw new Error('ESPN returned Unauthorized. Check your SWID and espn_s2 cookies for this private league.')
	}
	if (!response.ok) {
		throw new Error(`ESPN API returned status ${response.status}`)
	}

	const data = (await response.json()) as ESPNRawLeagueResponse
	const rawTeams = data.teams ?? []
	const formattedSwid = swid ? (swid.startsWith('{') ? swid : `{${swid}}`).toUpperCase() : ''

	// Determine user's team via teamId override or SWID owner match
	let selectedTeamId = input.teamId
	if (!selectedTeamId && formattedSwid) {
		const ownedTeam = rawTeams.find((t) =>
			(t.owners ?? []).some((o) => o.toUpperCase() === formattedSwid),
		)
		if (ownedTeam) {
			selectedTeamId = ownedTeam.id
		}
	}
	if (!selectedTeamId && rawTeams.length > 0) {
		selectedTeamId = rawTeams[0].id
	}

	const teams: ESPNTeamSummary[] = rawTeams
		.map((t, idx) => ({
			id: t.id,
			name: t.name || `${t.location || ''} ${t.nickname || ''}`.trim() || `Team ${t.id}`,
			abbrev: t.abbrev || `T${t.id}`,
			isMyTeam: t.id === selectedTeamId,
			playoffSeed: t.playoffSeed || idx + 1,
			record: t.record?.overall
				? {
						wins: t.record.overall.wins,
						losses: t.record.overall.losses,
						ties: t.record.overall.ties,
						winPct: t.record.overall.percentage ?? 0,
						gamesBack: t.record.overall.gamesBack ?? 0,
						pointsFor: t.record.overall.pointsFor ?? 0,
						pointsAgainst: t.record.overall.pointsAgainst ?? 0,
						streakType: t.record.overall.streakType ?? '',
						streakLength: t.record.overall.streakLength ?? 0,
					}
				: undefined,
		}))
		.sort((a, b) => a.playoffSeed - b.playoffSeed)

	const myRawTeam = rawTeams.find((t) => t.id === selectedTeamId)
	if (!myRawTeam) {
		throw new Error('Could not locate your team in this ESPN league.')
	}

	const currentMatchupPeriod = data.status?.currentMatchupPeriod || 1
	const weekOffset = input.weekOffset && input.weekOffset > 0 ? Math.min(input.weekOffset, 4) : 0
	const targetMatchupPeriod = currentMatchupPeriod + weekOffset

	const targetMatchup = (data.schedule ?? []).find(
		(s) =>
			s.matchupPeriodId === targetMatchupPeriod &&
			(s.home?.teamId === myRawTeam.id || s.away?.teamId === myRawTeam.id),
	)

	let opponentRawTeam: ESPNRawTeam | null = null
	let myLiveScore = 0
	let oppLiveScore = 0
	const myPlayerPointsMap = new Map<number, number>()
	const oppPlayerPointsMap = new Map<number, number>()

	const extractPlayerPoints = (side?: ESPNRawMatchupSide, targetMap?: Map<number, number>) => {
		if (!side || !targetMap) return
		for (const entry of side.rosterForMatchupPeriod?.entries ?? []) {
			if (entry.playerId && typeof entry.playerPoolEntry?.appliedStatTotal === 'number') {
				targetMap.set(entry.playerId, entry.playerPoolEntry.appliedStatTotal)
			}
		}
	}

	const addCurrentPeriodPoints = (side?: ESPNRawMatchupSide, accumMap?: Map<number, number>) => {
		if (!side || !accumMap) return
		for (const entry of side.rosterForCurrentScoringPeriod?.entries ?? []) {
			if (entry.playerId && typeof entry.playerPoolEntry?.appliedStatTotal === 'number') {
				accumMap.set(entry.playerId, (accumMap.get(entry.playerId) ?? 0) + entry.playerPoolEntry.appliedStatTotal)
			}
		}
	}

	const fetchPastScoringPeriodPoints = async (
		spId: number,
		matchupPeriodId: number,
	): Promise<Map<number, Map<number, number>>> => {
		const cacheKey = `${leagueId}:${season}:${spId}`
		const cached = dailyScoringPointsCache.get(cacheKey)
		if (cached && Date.now() - cached.fetchedAt < DAILY_SCORING_TTL_MS) {
			return cached.teamPlayerPoints
		}

		const teamPlayerPoints = new Map<number, Map<number, number>>()
		try {
			const spUrl = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/fhl/seasons/${season}/segments/0/leagues/${encodeURIComponent(leagueId)}?view=mMatchup&scoringPeriodId=${spId}`
			const spRes = await fetch(spUrl, { headers, cache: 'no-store' })
			if (!spRes.ok) return teamPlayerPoints
			const spData = (await spRes.json()) as { schedule?: ESPNRawScheduleItem[] }
			for (const item of spData.schedule ?? []) {
				if (item.matchupPeriodId !== matchupPeriodId) continue
				for (const side of [item.home, item.away]) {
					if (!side?.teamId) continue
					const pMap = teamPlayerPoints.get(side.teamId) ?? new Map<number, number>()
					for (const entry of side.rosterForCurrentScoringPeriod?.entries ?? []) {
						if (entry.playerId && typeof entry.playerPoolEntry?.appliedStatTotal === 'number') {
							pMap.set(entry.playerId, entry.playerPoolEntry.appliedStatTotal)
						}
					}
					teamPlayerPoints.set(side.teamId, pMap)
				}
			}
			dailyScoringPointsCache.set(cacheKey, { fetchedAt: Date.now(), teamPlayerPoints })
		} catch {
			// Best-effort enrichment for bench points; never fail the primary request
		}
		return teamPlayerPoints
	}

	if (targetMatchup) {
		const isHome = targetMatchup.home?.teamId === myRawTeam.id
		const mySide = isHome ? targetMatchup.home : targetMatchup.away
		const oppSide = isHome ? targetMatchup.away : targetMatchup.home

		const oppId = oppSide?.teamId
		opponentRawTeam = rawTeams.find((t) => t.id === oppId) ?? null

		if (weekOffset === 0) {
			myLiveScore = mySide?.totalPointsLive ?? mySide?.totalPoints ?? 0
			oppLiveScore = oppSide?.totalPointsLive ?? oppSide?.totalPoints ?? 0
			extractPlayerPoints(mySide, myPlayerPointsMap)
			extractPlayerPoints(oppSide, oppPlayerPointsMap)

			// Also aggregate daily rosterForCurrentScoringPeriod points across this matchup week so Bench & IR players show exact actual points & pace
			const currentSpId = data.scoringPeriodId || 1
			const weekSpIds = new Set<number>()
			for (const spKey of Object.keys(mySide?.pointsByScoringPeriod ?? {})) {
				const n = Number(spKey)
				if (!Number.isNaN(n) && n > 0 && n < currentSpId) weekSpIds.add(n)
			}
			for (const spKey of Object.keys(oppSide?.pointsByScoringPeriod ?? {})) {
				const n = Number(spKey)
				if (!Number.isNaN(n) && n > 0 && n < currentSpId) weekSpIds.add(n)
			}

			const myDailySum = new Map<number, number>()
			const oppDailySum = new Map<number, number>()
			addCurrentPeriodPoints(mySide, myDailySum)
			addCurrentPeriodPoints(oppSide, oppDailySum)

			if (weekSpIds.size > 0) {
				const pastDays = await Promise.all(
					Array.from(weekSpIds)
						.sort((a, b) => a - b)
						.map((sp) => fetchPastScoringPeriodPoints(sp, targetMatchupPeriod)),
				)
				for (const dayMap of pastDays) {
					const myDay = dayMap.get(myRawTeam.id)
					if (myDay) {
						for (const [pid, pts] of myDay.entries()) {
							myDailySum.set(pid, (myDailySum.get(pid) ?? 0) + pts)
						}
					}
					if (oppId !== undefined) {
						const oppDay = dayMap.get(oppId)
						if (oppDay) {
							for (const [pid, pts] of oppDay.entries()) {
								oppDailySum.set(pid, (oppDailySum.get(pid) ?? 0) + pts)
							}
						}
					}
				}
			}

			// Fill any player (especially Bench/IR) not already present in authoritative starter rosterForMatchupPeriod
			for (const [pid, pts] of myDailySum.entries()) {
				if (!myPlayerPointsMap.has(pid)) {
					myPlayerPointsMap.set(pid, pts)
				}
			}
			for (const [pid, pts] of oppDailySum.entries()) {
				if (!oppPlayerPointsMap.has(pid)) {
					oppPlayerPointsMap.set(pid, pts)
				}
			}
		}
	}

	const rawSlotCounts = data.settings?.rosterSettings?.lineupSlotCounts ?? {}
	const lineupSlotCounts: Record<number, number> = {}
	for (const [k, v] of Object.entries(rawSlotCounts)) {
		const slotNum = Number(k)
		if (!Number.isNaN(slotNum) && typeof v === 'number') {
			lineupSlotCounts[slotNum] = v
		}
	}

	const mapRoster = (rawTeam: ESPNRawTeam): ESPNRosterPlayerRaw[] => {
		const entries = rawTeam.roster?.entries ?? []
		return entries
			.map((entry) => {
				const p = entry.playerPoolEntry?.player
				const slotId = entry.lineupSlotId
				const isBench = slotId === 7
				const isIR = slotId === 8 || slotId === 9
				const isStarter = !isBench && !isIR

				return {
					espnPlayerId: entry.playerId,
					fullName: p?.fullName || `Player ${entry.playerId}`,
					firstName: p?.firstName || '',
					lastName: p?.lastName || '',
					proTeamAbbrev: ESPN_PRO_TEAM_TO_NHL_ABBREV[p?.proTeamId ?? 0] || 'FA',
					lineupSlotId: slotId,
					slotLabel: ESPN_LINEUP_SLOT_LABELS[slotId] || 'BN',
					isStarter,
					isBench,
					isIR,
					defaultPosition: ESPN_POSITION_LABELS[p?.defaultPositionId ?? 1] || 'F',
					eligibleSlotIds: p?.eligibleSlots ?? [],
					injuryStatus: p?.injuryStatus || 'ACTIVE',
					injured: Boolean(p?.injured) || (p?.injuryStatus !== undefined && p.injuryStatus !== 'ACTIVE'),
					keeperValue: entry.playerPoolEntry?.keeperValue,
				}
			})
			.sort((a, b) => (SLOT_SORT_ORDER[a.lineupSlotId] ?? 99) - (SLOT_SORT_ORDER[b.lineupSlotId] ?? 99))
	}

	return {
		leagueName: data.settings?.name || `League ${leagueId}`,
		leagueId,
		season: data.seasonId || season,
		matchupPeriodId: targetMatchupPeriod,
		currentMatchupPeriodId: currentMatchupPeriod,
		weekOffset,
		scoringPeriodId: data.scoringPeriodId || 1,
		playoffTeamCount: data.settings?.scheduleSettings?.playoffTeamCount ?? 4,
		lineupSlotCounts,
		teams,
		myTeamSummary: teams.find((t) => t.id === myRawTeam.id)!,
		myRosterRaw: mapRoster(myRawTeam),
		myLiveScore,
		myPlayerPointsMap,
		opponentTeamSummary: opponentRawTeam ? teams.find((t) => t.id === opponentRawTeam.id) ?? null : null,
		opponentRosterRaw: opponentRawTeam ? mapRoster(opponentRawTeam) : [],
		oppLiveScore,
		oppPlayerPointsMap,
		leagueScoringFromESPN: parseESPNScoringItems(data.settings?.scoringSettings?.scoringItems),
		usingEnvCredentials,
	}
}

interface ESPNRawKonaPlayerEntry {
	id: number
	status?: string
	player?: {
		fullName?: string
		proTeamId?: number
		defaultPositionId?: number
		injuryStatus?: string
		ownership?: {
			percentOwned?: number
			percentChange?: number
		}
	}
}

export async function fetchESPNFreeAgents(input: ESPNCredentialsInput = {}, limit = 250): Promise<{
	leagueId: string
	freeAgents: ESPNFreeAgentRaw[]
	leagueScoringFromESPN: ScoringSettings | null
	scheduleMeta: {
		scoringPeriodId: number
		finalScoringPeriod: number
		matchupPeriodCount: number
		playoffMatchupPeriodLength: number
		playoffTeamCount: number
		matchupPeriods: Record<string, number[]>
	}
}> {
	const leagueId = (input.leagueId || process.env.ESPN_LEAGUE_ID || '').trim()
	const swid = (input.swid || process.env.ESPN_SWID || '').trim()
	const espnS2 = (input.espnS2 || process.env.ESPN_S2 || '').trim()
	const season = input.season || getESPNSeasonYear()

	if (!leagueId) {
		throw new Error('ESPN League ID is required.')
	}

	const filter = JSON.stringify({
		players: {
			filterStatus: { value: ['FREEAGENT', 'WAIVERS'] },
			limit,
			sortPercOwned: { sortPriority: 1, sortAsc: false },
		},
	})

	const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/fhl/seasons/${season}/segments/0/leagues/${encodeURIComponent(leagueId)}?view=kona_player_info&view=mSettings&view=mStatus`

	const headers: Record<string, string> = {
		Accept: 'application/json',
		'x-fantasy-filter': filter,
	}
	if (swid && espnS2) {
		const formattedSwid = swid.startsWith('{') ? swid : `{${swid}}`
		headers.Cookie = `SWID=${formattedSwid}; espn_s2=${espnS2}`
	}

	const response = await fetch(url, {
		headers,
		cache: 'no-store',
	})

	if (response.status === 401 || response.status === 403) {
		throw new Error('ESPN returned Unauthorized. Check your SWID and espn_s2 cookies.')
	}
	if (!response.ok) {
		throw new Error(`ESPN Free Agents API returned status ${response.status}`)
	}

	const data = (await response.json()) as {
		scoringPeriodId?: number
		status?: {
			finalScoringPeriod?: number
		}
		players?: ESPNRawKonaPlayerEntry[]
		settings?: {
			scheduleSettings?: {
				playoffTeamCount?: number
				matchupPeriodCount?: number
				playoffMatchupPeriodLength?: number
				matchupPeriods?: Record<string, number[]>
			}
			scoringSettings?: {
				scoringItems?: Array<{ statId: number; points: number }>
			}
		}
	}

	const freeAgents: ESPNFreeAgentRaw[] = (data.players ?? [])
		.filter((entry) => entry?.player?.fullName)
		.map((entry) => {
			const p = entry.player!
			const posLabel = ESPN_POSITION_LABELS[p.defaultPositionId ?? 1] || 'F'
			const positionGroup: 'F' | 'D' | 'G' = posLabel === 'G' ? 'G' : posLabel === 'D' ? 'D' : 'F'

			return {
				espnPlayerId: entry.id,
				fullName: p.fullName!,
				proTeamAbbrev: ESPN_PRO_TEAM_TO_NHL_ABBREV[p.proTeamId ?? 0] || 'FA',
				defaultPosition: posLabel,
				positionGroup,
				availabilityStatus: entry.status || 'FREEAGENT',
				injuryStatus: p.injuryStatus || 'ACTIVE',
				percentOwned: Number((p.ownership?.percentOwned ?? 0).toFixed(1)),
				percentChange: Number((p.ownership?.percentChange ?? 0).toFixed(2)),
			}
		})

	const ss = data.settings?.scheduleSettings

	return {
		leagueId,
		freeAgents,
		leagueScoringFromESPN: parseESPNScoringItems(data.settings?.scoringSettings?.scoringItems),
		scheduleMeta: {
			scoringPeriodId: data.scoringPeriodId || 1,
			finalScoringPeriod: data.status?.finalScoringPeriod || 188,
			matchupPeriodCount: ss?.matchupPeriodCount ?? 22,
			playoffMatchupPeriodLength: ss?.playoffMatchupPeriodLength ?? 2,
			playoffTeamCount: ss?.playoffTeamCount ?? 4,
			matchupPeriods: ss?.matchupPeriods ?? {},
		},
	}
}

export async function fetchESPNLeagueAllRosters(input: ESPNCredentialsInput = {}) {
	const leagueId = (input.leagueId || process.env.ESPN_LEAGUE_ID || '').trim()
	const swid = (input.swid || process.env.ESPN_SWID || '').trim()
	const espnS2 = (input.espnS2 || process.env.ESPN_S2 || '').trim()
	const season = input.season || getESPNSeasonYear()

	if (!leagueId) {
		throw new Error('ESPN League ID is required.')
	}

	const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/fhl/seasons/${season}/segments/0/leagues/${encodeURIComponent(leagueId)}?view=mTeam&view=mRoster&view=mSettings&view=mStatus`

	const headers: Record<string, string> = {
		Accept: 'application/json',
	}
	if (swid && espnS2) {
		const formattedSwid = swid.startsWith('{') ? swid : `{${swid}}`
		headers.Cookie = `SWID=${formattedSwid}; espn_s2=${espnS2}`
	}

	const response = await fetch(url, {
		headers,
		cache: 'no-store',
	})

	if (response.status === 401 || response.status === 403) {
		throw new Error('ESPN returned Unauthorized. Check your SWID and espn_s2 cookies.')
	}
	if (!response.ok) {
		throw new Error(`ESPN API returned status ${response.status}`)
	}

	const data = (await response.json()) as ESPNRawLeagueResponse
	const rawTeams = data.teams ?? []
	const formattedSwid = swid ? (swid.startsWith('{') ? swid : `{${swid}}`).toUpperCase() : ''

	let selectedTeamId = input.teamId
	if (!selectedTeamId && formattedSwid) {
		const ownedTeam = rawTeams.find((t) =>
			(t.owners ?? []).some((o) => o.toUpperCase() === formattedSwid),
		)
		if (ownedTeam) selectedTeamId = ownedTeam.id
	}
	if (!selectedTeamId && rawTeams.length > 0) {
		selectedTeamId = rawTeams[0].id
	}

	const teamsWithRosters = rawTeams
		.map((t, idx) => {
			const summary: ESPNTeamSummary = {
				id: t.id,
				name: t.name || `${t.location || ''} ${t.nickname || ''}`.trim() || `Team ${t.id}`,
				abbrev: t.abbrev || `T${t.id}`,
				isMyTeam: t.id === selectedTeamId,
				playoffSeed: t.playoffSeed || idx + 1,
				record: t.record?.overall
					? {
							wins: t.record.overall.wins,
							losses: t.record.overall.losses,
							ties: t.record.overall.ties,
							winPct: t.record.overall.percentage ?? 0,
							gamesBack: t.record.overall.gamesBack ?? 0,
							pointsFor: t.record.overall.pointsFor ?? 0,
							pointsAgainst: t.record.overall.pointsAgainst ?? 0,
							streakType: t.record.overall.streakType ?? '',
							streakLength: t.record.overall.streakLength ?? 0,
						}
					: undefined,
			}

			const roster: ESPNRosterPlayerRaw[] = (t.roster?.entries ?? [])
				.map((entry) => {
					const p = entry.playerPoolEntry?.player
					const slotId = entry.lineupSlotId
					const isBench = slotId === 7
					const isIR = slotId === 8 || slotId === 9
					return {
						espnPlayerId: entry.playerId,
						fullName: p?.fullName || `Player ${entry.playerId}`,
						firstName: p?.firstName || '',
						lastName: p?.lastName || '',
						proTeamAbbrev: ESPN_PRO_TEAM_TO_NHL_ABBREV[p?.proTeamId ?? 0] || 'FA',
						lineupSlotId: slotId,
						slotLabel: ESPN_LINEUP_SLOT_LABELS[slotId] || 'BN',
						isStarter: !isBench && !isIR,
						isBench,
						isIR,
						defaultPosition: ESPN_POSITION_LABELS[p?.defaultPositionId ?? 1] || 'F',
						eligibleSlotIds: p?.eligibleSlots ?? [],
						injuryStatus: p?.injuryStatus || 'ACTIVE',
						injured: Boolean(p?.injured) || (p?.injuryStatus !== undefined && p.injuryStatus !== 'ACTIVE'),
						keeperValue: entry.playerPoolEntry?.keeperValue,
					}
				})
				.sort((a, b) => (SLOT_SORT_ORDER[a.lineupSlotId] ?? 99) - (SLOT_SORT_ORDER[b.lineupSlotId] ?? 99))

			return { summary, roster }
		})
		.sort((a, b) => a.summary.playoffSeed - b.summary.playoffSeed)

	const scheduleSettings = data.settings?.scheduleSettings

	return {
		leagueId,
		leagueName: data.settings?.name || `League ${leagueId}`,
		season: data.seasonId || season,
		scoringPeriodId: data.scoringPeriodId || 1,
		finalScoringPeriod: data.status?.finalScoringPeriod || 188,
		currentMatchupPeriod: data.status?.currentMatchupPeriod || 1,
		playoffTeamCount: scheduleSettings?.playoffTeamCount ?? 4,
		matchupPeriodCount: scheduleSettings?.matchupPeriodCount ?? 22,
		playoffMatchupPeriodLength: scheduleSettings?.playoffMatchupPeriodLength ?? 2,
		matchupPeriods: scheduleSettings?.matchupPeriods ?? {},
		myTeamId: selectedTeamId ?? teamsWithRosters[0]?.summary.id ?? 1,
		teamsWithRosters,
		leagueScoringFromESPN: parseESPNScoringItems(data.settings?.scoringSettings?.scoringItems),
	}
}
