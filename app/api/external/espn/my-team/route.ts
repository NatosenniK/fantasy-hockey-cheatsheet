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
import { RoundingService } from '@/app/utils/rounding-util'

const COMPLETED_GAME_STATES = new Set(['FINAL', 'OFF'])

function isGameRemaining(game: { gameState?: string }): boolean {
	if (!game.gameState) return true
	return !COMPLETED_GAME_STATES.has(game.gameState)
}

function projectRosterFromBulk(
	rawRoster: ESPNRosterPlayerRaw[],
	teamSummary: ESPNTeamSummary,
	liveScore: number,
	bulkSnapshot: LeagueBulkSnapshot,
	teamScheduleMap: Map<string, Games>,
	leagueTeamMetrics: LeagueTeamMetrics,
	scoring: ScoringSettings,
): ProjectedTeamData {
	const projectedPlayers: ProjectedRosterPlayer[] = rawRoster.map((entry) => {
		const isGoalie = entry.defaultPosition === 'G'
		const matchedPlayer =
			entry.proTeamAbbrev !== 'FA'
				? matchAndBuildBulkPlayer(bulkSnapshot, entry.fullName, entry.proTeamAbbrev, isGoalie)
				: null

		if (!matchedPlayer) {
			return {
				espn: entry,
				matched: false,
				nhlPlayerId: null,
				playerProfile: null,
				games: teamScheduleMap.get(entry.proTeamAbbrev) ?? [],
				remainingGames: (teamScheduleMap.get(entry.proTeamAbbrev) ?? []).filter(isGameRemaining),
				recentPerformance: [],
				realtimeStats: null,
				expectedWeeklyPointTotal: 0,
				remainingWeeklyPointTotal: 0,
				gameProjections: [],
				remainingGameProjections: [],
				projectionBreakdown: null,
			}
		}

		const { nhlPlayerId, teamAbbrev, playerProfile, recentPerformance, realtimeStats } = matchedPlayer
		const games = teamScheduleMap.get(teamAbbrev) ?? teamScheduleMap.get(entry.proTeamAbbrev) ?? []
		const remainingGames = games.filter(isGameRemaining)
		const ruledOut = isESPNPlayerRuledOut(entry)

		if (playerProfile.position === 'G') {
			const fullCalc = PlayerStatCalcUtil.calculateGoalie(playerProfile, games, {}, recentPerformance, {
				leagueTeamMetrics,
				scoring,
			})
			const remCalc =
				remainingGames.length === games.length
					? fullCalc
					: PlayerStatCalcUtil.calculateGoalie(playerProfile, remainingGames, {}, recentPerformance, {
							leagueTeamMetrics,
							scoring,
						})

			return {
				espn: entry,
				matched: true,
				nhlPlayerId,
				playerProfile,
				games,
				remainingGames,
				recentPerformance,
				realtimeStats: null,
				expectedWeeklyPointTotal: ruledOut ? 0 : fullCalc.expectedWeeklyPointTotal,
				remainingWeeklyPointTotal: ruledOut ? 0 : remCalc.expectedWeeklyPointTotal,
				gameProjections: ruledOut
					? fullCalc.gameProjections.map((gp) => ({ ...gp, projectedPoints: 0 }))
					: fullCalc.gameProjections,
				remainingGameProjections: ruledOut
					? remCalc.gameProjections.map((gp) => ({ ...gp, projectedPoints: 0 }))
					: remCalc.gameProjections,
				projectionBreakdown: ruledOut
					? { ...fullCalc.projectionBreakdown, projectedStarts: 0 }
					: fullCalc.projectionBreakdown,
			}
		}

		const fullCalc = PlayerStatCalcUtil.calculateSkater(playerProfile, games, {}, recentPerformance, {
			realtimeStats,
			leagueTeamMetrics,
			scoring,
		})
		const remCalc =
			remainingGames.length === games.length
				? fullCalc
				: PlayerStatCalcUtil.calculateSkater(playerProfile, remainingGames, {}, recentPerformance, {
						realtimeStats,
						leagueTeamMetrics,
						scoring,
					})

		return {
			espn: entry,
			matched: true,
			nhlPlayerId,
			playerProfile,
			games,
			remainingGames,
			recentPerformance,
			realtimeStats,
			expectedWeeklyPointTotal: ruledOut ? 0 : fullCalc.expectedWeeklyPointTotal,
			remainingWeeklyPointTotal: ruledOut ? 0 : remCalc.expectedWeeklyPointTotal,
			gameProjections: ruledOut
				? fullCalc.gameProjections.map((gp) => ({ ...gp, projectedPoints: 0 }))
				: fullCalc.gameProjections,
			remainingGameProjections: ruledOut
				? remCalc.gameProjections.map((gp) => ({ ...gp, projectedPoints: 0 }))
				: remCalc.gameProjections,
			projectionBreakdown: fullCalc.projectionBreakdown,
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

	return {
		team: teamSummary,
		liveScore: RoundingService.roundToDecimal(liveScore, 2),
		starterProjectedTotal: RoundingService.roundToDecimal(starterProjectedTotal, 2),
		starterRemainingProjected: RoundingService.roundToDecimal(starterRemainingProjected, 2),
		projectedFinalScore: RoundingService.roundToDecimal(liveScore + starterRemainingProjected, 2),
		benchProjectedTotal: RoundingService.roundToDecimal(benchProjectedTotal, 2),
		starterExpectedGames: RoundingService.roundToDecimal(starterExpectedGames, 1),
		starterRemainingExpectedGames: RoundingService.roundToDecimal(starterRemainingExpectedGames, 1),
		starterSkaterGames: RoundingService.roundToDecimal(starterSkaterGames, 1),
		starterGoalieStarts: RoundingService.roundToDecimal(starterGoalieStarts, 1),
		roster: projectedPlayers,
	}
}

async function handleRequest(credentials: ESPNCredentialsInput) {
	// Fetch ESPN league, live team metrics, full weekly NHL schedule (1 call!), and bulk league player stats in parallel
	const [leagueData, leagueTeamMetrics, teamScheduleMap, bulkSnapshot] = await Promise.all([
		fetchESPNLeagueData(credentials),
		NHLTeamAPI.fetchLeagueTeamMetrics(),
		fetchWeeklyScheduleByTeam(),
		fetchLeagueBulkSnapshot(),
	])

	const scoring = leagueData.leagueScoringFromESPN ?? DEFAULT_SCORING_SETTINGS

	// Project both teams synchronously in <2ms from the cached bulk league snapshot (zero per-player NHL API calls!)
	const myTeam = projectRosterFromBulk(
		leagueData.myRosterRaw,
		leagueData.myTeamSummary,
		leagueData.myLiveScore,
		bulkSnapshot,
		teamScheduleMap,
		leagueTeamMetrics,
		scoring,
	)

	const opponentTeam = leagueData.opponentTeamSummary
		? projectRosterFromBulk(
				leagueData.opponentRosterRaw,
				leagueData.opponentTeamSummary,
				leagueData.oppLiveScore,
				bulkSnapshot,
				teamScheduleMap,
				leagueTeamMetrics,
				scoring,
			)
		: null

	const payload: ESPNMyTeamResponse = {
		leagueName: leagueData.leagueName,
		leagueId: leagueData.leagueId,
		season: leagueData.season,
		matchupPeriodId: leagueData.matchupPeriodId,
		scoringPeriodId: leagueData.scoringPeriodId,
		playoffTeamCount: leagueData.playoffTeamCount,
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
		const teamId = teamIdParam ? Number(teamIdParam) : undefined
		return await handleRequest({ teamId: teamId && !Number.isNaN(teamId) ? teamId : undefined })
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
