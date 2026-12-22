import { NextResponse } from 'next/server'
import { fetchESPNLeagueData } from '@/app/lib/api/external/espn/espn.api'
import {
	ESPNCredentialsInput,
	ESPNMyTeamResponse,
	ESPNRosterPlayerRaw,
	ESPNTeamSummary,
	ProjectedRosterPlayer,
	ProjectedTeamData,
	isESPNPlayerRuledOut,
} from '@/app/lib/api/external/espn/espn.types'
import {
	LeagueBulkSnapshot,
	fetchLeagueBulkSnapshot,
	fetchWeeklyScheduleByTeam,
	matchAndBuildBulkPlayer,
} from '@/app/lib/api/external/nhl/nhl-league-bulk.api'
import { Games } from '@/app/lib/api/external/nhl/nhl-player.types'
import { NHLTeamAPI } from '@/app/lib/api/external/nhl/nhl-teams.api'
import { LeagueTeamMetrics } from '@/app/lib/api/external/nhl/nhl-teams.types'
import { DEFAULT_SCORING_SETTINGS, ScoringSettings } from '@/app/lib/config'
import { PlayerStatCalcUtil } from '@/app/utils/calculate-stats.util'
import { DateService } from '@/app/utils/date.util'
import { RoundingService } from '@/app/utils/rounding-util'

const COMPLETED_GAME_STATES = new Set(['FINAL', 'OFF', 'OVER'])

function isGameRemaining(
	game: { gameState?: string; gameDate?: string },
	todayEasternKey: string,
	weekOffset: number,
): boolean {
	if (weekOffset > 0) return true
	if (game.gameState && COMPLETED_GAME_STATES.has(game.gameState)) {
		return false
	}
	if (game.gameDate && game.gameDate < todayEasternKey) {
		return false
	}
	return true
}

function detectBackToBackDates(games: Games): string[] {
	if (games.length < 2) return []
	const sortedDates = [...new Set(games.map((g) => g.gameDate))].sort()
	const b2bSet = new Set<string>()
	for (let i = 1; i < sortedDates.length; i++) {
		const prev = new Date(`${sortedDates[i - 1]}T12:00:00Z`).getTime()
		const curr = new Date(`${sortedDates[i]}T12:00:00Z`).getTime()
		if (Math.round((curr - prev) / (24 * 60 * 60 * 1000)) === 1) {
			b2bSet.add(sortedDates[i - 1])
			b2bSet.add(sortedDates[i])
		}
	}
	return Array.from(b2bSet).sort()
}

function projectRosterFromBulk(
	rawRoster: ESPNRosterPlayerRaw[],
	teamSummary: ESPNTeamSummary,
	liveScore: number,
	playerPointsMap: Map<number, number>,
	bulkSnapshot: LeagueBulkSnapshot,
	teamScheduleMap: Map<string, Games>,
	leagueTeamMetrics: LeagueTeamMetrics,
	scoring: ScoringSettings,
	weekOffset: number,
): ProjectedTeamData {
	const todayEasternKey = DateService.getEasternDateKey()
	const projectedPlayers: ProjectedRosterPlayer[] = rawRoster.map((entry) => {
		const isGoalie = entry.defaultPosition === 'G'
		const isDefense = entry.defaultPosition === 'D'
		const actualWeekPoints =
			weekOffset === 0
				? RoundingService.roundToDecimal(playerPointsMap.get(entry.espnPlayerId) ?? 0, 2)
				: 0
		const matchedPlayer =
			entry.proTeamAbbrev !== 'FA'
				? matchAndBuildBulkPlayer(bulkSnapshot, entry.fullName, entry.proTeamAbbrev, isGoalie, isDefense)
				: null

		if (!matchedPlayer) {
			const fallbackGames = teamScheduleMap.get(entry.proTeamAbbrev) ?? []
			const fallbackRemaining = fallbackGames.filter((g) => isGameRemaining(g, todayEasternKey, weekOffset))
			const b2bDates = detectBackToBackDates(fallbackGames)
			return {
				espn: entry,
				matched: false,
				nhlPlayerId: null,
				playerProfile: null,
				games: fallbackGames,
				remainingGames: fallbackRemaining,
				recentPerformance: [],
				realtimeStats: null,
				actualWeekPoints,
				completedGamesCount: fallbackGames.length - fallbackRemaining.length,
				completedGamesProjected: 0,
				expectedWeeklyPointTotal: 0,
				remainingWeeklyPointTotal: 0,
				liveUpdatedProjection: actualWeekPoints,
				paceDelta: null,
				hasBackToBack: b2bDates.length > 0,
				backToBackDates: b2bDates,
				gameProjections: [],
				remainingGameProjections: [],
				projectionBreakdown: null,
			}
		}

		const { nhlPlayerId, teamAbbrev, playerProfile, recentPerformance, realtimeStats } = matchedPlayer
		const games = teamScheduleMap.get(teamAbbrev) ?? teamScheduleMap.get(entry.proTeamAbbrev) ?? []
		const remainingGames = games.filter((g) => isGameRemaining(g, todayEasternKey, weekOffset))
		const completedGameIds = new Set(
			games.filter((g) => !isGameRemaining(g, todayEasternKey, weekOffset)).map((g) => String(g.id)),
		)
		const completedGamesCount = completedGameIds.size
		const ruledOut = isESPNPlayerRuledOut(entry)
		const b2bDates = detectBackToBackDates(games)

		const fullCalc =
			playerProfile.position === 'G'
				? PlayerStatCalcUtil.calculateGoalie(playerProfile, games, {}, recentPerformance, {
						leagueTeamMetrics,
						scoring,
					})
				: PlayerStatCalcUtil.calculateSkater(playerProfile, games, {}, recentPerformance, {
						realtimeStats,
						leagueTeamMetrics,
						scoring,
					})

		const remCalc =
			remainingGames.length === games.length
				? fullCalc
				: playerProfile.position === 'G'
					? PlayerStatCalcUtil.calculateGoalie(playerProfile, remainingGames, {}, recentPerformance, {
							leagueTeamMetrics,
							scoring,
						})
					: PlayerStatCalcUtil.calculateSkater(playerProfile, remainingGames, {}, recentPerformance, {
							realtimeStats,
							leagueTeamMetrics,
							scoring,
						})

		const expectedWeekly = ruledOut ? 0 : fullCalc.expectedWeeklyPointTotal
		const remainingWeekly = ruledOut ? 0 : remCalc.expectedWeeklyPointTotal
		const completedGamesProjected = RoundingService.roundToDecimal(
			Math.max(0, expectedWeekly - remainingWeekly),
			2,
		)
		const liveUpdatedProjection = RoundingService.roundToDecimal(actualWeekPoints + remainingWeekly, 2)

		const shouldShowPace =
			!ruledOut &&
			(entry.isStarter || actualWeekPoints !== 0) &&
			(playerProfile.position === 'G'
				? actualWeekPoints !== 0 || completedGamesCount >= 2
				: completedGamesCount > 0 || actualWeekPoints !== 0)

		const paceDelta = shouldShowPace
			? RoundingService.roundToDecimal(actualWeekPoints - completedGamesProjected, 2)
			: null

		const taggedGameProjections = fullCalc.gameProjections.map((gp) => ({
			...gp,
			projectedPoints: ruledOut ? 0 : gp.projectedPoints,
			isCompleted: completedGameIds.has(gp.gameId),
		}))

		const taggedRemProjections = remCalc.gameProjections.map((gp) => ({
			...gp,
			projectedPoints: ruledOut ? 0 : gp.projectedPoints,
			isCompleted: false,
		}))

		return {
			espn: entry,
			matched: true,
			nhlPlayerId,
			playerProfile,
			games,
			remainingGames,
			recentPerformance,
			realtimeStats: playerProfile.position === 'G' ? null : realtimeStats,
			actualWeekPoints,
			completedGamesCount,
			completedGamesProjected,
			expectedWeeklyPointTotal: expectedWeekly,
			remainingWeeklyPointTotal: remainingWeekly,
			liveUpdatedProjection,
			paceDelta,
			hasBackToBack: b2bDates.length > 0,
			backToBackDates: b2bDates,
			gameProjections: taggedGameProjections,
			remainingGameProjections: taggedRemProjections,
			projectionBreakdown:
				ruledOut && playerProfile.position === 'G'
					? { ...fullCalc.projectionBreakdown, projectedStarts: 0 }
					: fullCalc.projectionBreakdown,
		}
	})

	let starterProjectedTotal = 0
	let starterRemainingProjected = 0
	let benchProjectedTotal = 0
	let starterExpectedGames = 0
	let starterRemainingExpectedGames = 0
	let starterSkaterGames = 0
	let starterGoalieStarts = 0

	for (const p of projectedPlayers) {
		const ruledOut = isESPNPlayerRuledOut(p.espn)
		if (p.espn.isStarter) {
			starterProjectedTotal += p.expectedWeeklyPointTotal
			starterRemainingProjected += p.remainingWeeklyPointTotal
			if (!ruledOut) {
				const isGoalie = p.playerProfile?.position === 'G' || p.espn.defaultPosition === 'G'
				const fullGP = isGoalie ? (p.projectionBreakdown?.projectedStarts ?? p.games.length) : p.games.length
				const remRatio = p.games.length > 0 ? p.remainingGames.length / p.games.length : 0
				const remGP = isGoalie ? fullGP * remRatio : p.remainingGames.length

				starterExpectedGames += fullGP
				starterRemainingExpectedGames += remGP
				if (isGoalie) {
					starterGoalieStarts += fullGP
				} else {
					starterSkaterGames += fullGP
				}
			}
		} else if (p.espn.isBench) {
			benchProjectedTotal += p.expectedWeeklyPointTotal
		}
	}

	const roundedStarterProj = RoundingService.roundToDecimal(starterProjectedTotal, 2)
	const roundedStarterRem = RoundingService.roundToDecimal(starterRemainingProjected, 2)
	const projectedFinalScore = RoundingService.roundToDecimal(liveScore + roundedStarterRem, 2)
	const teamPaceDelta = RoundingService.roundToDecimal(projectedFinalScore - roundedStarterProj, 2)

	return {
		team: teamSummary,
		liveScore: RoundingService.roundToDecimal(liveScore, 2),
		starterProjectedTotal: roundedStarterProj,
		starterRemainingProjected: roundedStarterRem,
		projectedFinalScore,
		teamPaceDelta,
		benchProjectedTotal: RoundingService.roundToDecimal(benchProjectedTotal, 2),
		starterExpectedGames: RoundingService.roundToDecimal(starterExpectedGames, 1),
		starterRemainingExpectedGames: RoundingService.roundToDecimal(starterRemainingExpectedGames, 1),
		starterSkaterGames: RoundingService.roundToDecimal(starterSkaterGames, 1),
		starterGoalieStarts: RoundingService.roundToDecimal(starterGoalieStarts, 1),
		roster: projectedPlayers,
	}
}

async function handleRequest(credentials: ESPNCredentialsInput) {
	const weekOffset = credentials.weekOffset && credentials.weekOffset > 0 ? Math.min(credentials.weekOffset, 4) : 0
	const weekRange = DateService.getWeekRange(weekOffset)

	// Fetch ESPN league, live team metrics, full weekly NHL schedule (1 call!), and bulk league player stats in parallel
	const [leagueData, leagueTeamMetrics, teamScheduleMap, bulkSnapshot] = await Promise.all([
		fetchESPNLeagueData({ ...credentials, weekOffset }),
		NHLTeamAPI.fetchLeagueTeamMetrics(),
		fetchWeeklyScheduleByTeam(weekOffset),
		fetchLeagueBulkSnapshot(),
	])

	const scoring = leagueData.leagueScoringFromESPN ?? DEFAULT_SCORING_SETTINGS

	// Project both teams synchronously in <2ms from the cached bulk league snapshot (zero per-player NHL API calls!)
	const myTeam = projectRosterFromBulk(
		leagueData.myRosterRaw,
		leagueData.myTeamSummary,
		leagueData.myLiveScore,
		leagueData.myPlayerPointsMap,
		bulkSnapshot,
		teamScheduleMap,
		leagueTeamMetrics,
		scoring,
		weekOffset,
	)

	const opponentTeam = leagueData.opponentTeamSummary
		? projectRosterFromBulk(
				leagueData.opponentRosterRaw,
				leagueData.opponentTeamSummary,
				leagueData.oppLiveScore,
				leagueData.oppPlayerPointsMap,
				bulkSnapshot,
				teamScheduleMap,
				leagueTeamMetrics,
				scoring,
				weekOffset,
			)
		: null

	const payload: ESPNMyTeamResponse = {
		leagueName: leagueData.leagueName,
		leagueId: leagueData.leagueId,
		season: leagueData.season,
		matchupPeriodId: leagueData.matchupPeriodId,
		currentMatchupPeriodId: leagueData.currentMatchupPeriodId,
		weekOffset,
		weekRange: {
			startDateStr: weekRange.startDateStr,
			endDateStr: weekRange.endDateStr,
		},
		scoringPeriodId: leagueData.scoringPeriodId,
		playoffTeamCount: leagueData.playoffTeamCount,
		lineupSlotCounts: leagueData.lineupSlotCounts,
		teams: leagueData.teams,
		myTeam,
		opponentTeam,
		leagueScoringFromESPN: leagueData.leagueScoringFromESPN,
		leagueTeamMetrics,
		usingEnvCredentials: leagueData.usingEnvCredentials,
	}

	return NextResponse.json(payload)
}

export async function GET(request: Request) {
	try {
		if (!process.env.ESPN_LEAGUE_ID) {
			return NextResponse.json({ needsSetup: true }, { status: 200 })
		}
		const { searchParams } = new URL(request.url)
		const teamIdParam = searchParams.get('teamId')
		const weekOffsetParam = searchParams.get('weekOffset')
		const teamId = teamIdParam ? Number(teamIdParam) : undefined
		const weekOffset = weekOffsetParam ? Number(weekOffsetParam) : 0
		return await handleRequest({
			teamId: teamId && !Number.isNaN(teamId) ? teamId : undefined,
			weekOffset: !Number.isNaN(weekOffset) && weekOffset > 0 ? weekOffset : 0,
		})
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Failed to load ESPN team'
		const status = message.includes('required') ? 400 : message.includes('Unauthorized') ? 401 : 500
		return NextResponse.json({ error: message }, { status })
	}
}

export async function POST(request: Request) {
	try {
		const body = (await request.json()) as ESPNCredentialsInput
		return await handleRequest(body)
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Failed to load ESPN team'
		const status = message.includes('required') ? 400 : message.includes('Unauthorized') ? 401 : 500
		return NextResponse.json({ error: message }, { status })
	}
}
