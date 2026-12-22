import { NextResponse } from 'next/server'
import { fetchESPNFreeAgents } from '@/app/lib/api/external/espn/espn.api'
import {
	ESPNCredentialsInput,
	ESPNFreeAgentsResponse,
	ProjectedFreeAgent,
	isESPNPlayerRuledOut,
} from '@/app/lib/api/external/espn/espn.types'
import {
	fetchLeagueBulkSnapshot,
	fetchWeeklyScheduleByTeam,
	matchAndBuildBulkPlayer,
} from '@/app/lib/api/external/nhl/nhl-league-bulk.api'
import { Games } from '@/app/lib/api/external/nhl/nhl-player.types'
import { NHLTeamAPI } from '@/app/lib/api/external/nhl/nhl-teams.api'
import { DEFAULT_SCORING_SETTINGS } from '@/app/lib/config'
import { PlayerStatCalcUtil } from '@/app/utils/calculate-stats.util'
import { DateService } from '@/app/utils/date.util'
import { RoundingService } from '@/app/utils/rounding-util'

function hasBackToBackGames(games: Games): boolean {
	if (games.length < 2) return false
	const sortedDates = [...new Set(games.map((g) => g.gameDate))].sort()
	for (let i = 1; i < sortedDates.length; i++) {
		const prev = new Date(`${sortedDates[i - 1]}T12:00:00Z`).getTime()
		const curr = new Date(`${sortedDates[i]}T12:00:00Z`).getTime()
		if (Math.round((curr - prev) / (24 * 60 * 60 * 1000)) === 1) {
			return true
		}
	}
	return false
}

async function handleRequest(credentials: ESPNCredentialsInput) {
	const [espnData, leagueTeamMetrics, nextWeekScheduleMap, bulkSnapshot] = await Promise.all([
		fetchESPNFreeAgents(credentials, 250),
		NHLTeamAPI.fetchLeagueTeamMetrics(),
		fetchWeeklyScheduleByTeam(1),
		fetchLeagueBulkSnapshot(),
	])

	const scoring = espnData.leagueScoringFromESPN ?? DEFAULT_SCORING_SETTINGS
	const nextWeekRange = DateService.getWeekRange(1)

	const projected: ProjectedFreeAgent[] = []

	for (const fa of espnData.freeAgents) {
		if (fa.proTeamAbbrev === 'FA') continue
		const isGoalie = fa.positionGroup === 'G'
		const isDefense = fa.positionGroup === 'D'
		const matched = matchAndBuildBulkPlayer(bulkSnapshot, fa.fullName, fa.proTeamAbbrev, isGoalie, isDefense)
		if (!matched) continue

		const { nhlPlayerId, teamAbbrev, playerProfile, recentPerformance, realtimeStats } = matched
		const nextWeekGames = nextWeekScheduleMap.get(teamAbbrev) ?? nextWeekScheduleMap.get(fa.proTeamAbbrev) ?? []
		const ruledOut = isESPNPlayerRuledOut({ isIR: false, injuryStatus: fa.injuryStatus })

		const calc = isGoalie
			? PlayerStatCalcUtil.calculateGoalie(playerProfile, nextWeekGames, {}, recentPerformance, {
					leagueTeamMetrics,
					scoring,
				})
			: PlayerStatCalcUtil.calculateSkater(playerProfile, nextWeekGames, {}, recentPerformance, {
					realtimeStats,
					leagueTeamMetrics,
					scoring,
				})

		const nextWeekProjectedPoints = ruledOut ? 0 : calc.expectedWeeklyPointTotal
		const hotFormDelta =
			calc.projectionBreakdown.recentAvgPerGame > 0 && calc.projectionBreakdown.seasonAvgPerGame > 0
				? RoundingService.roundToDecimal(
						calc.projectionBreakdown.recentAvgPerGame - calc.projectionBreakdown.seasonAvgPerGame,
						2,
					)
				: 0

		projected.push({
			espn: fa,
			nhlPlayerId,
			playerProfile,
			recentPerformance,
			realtimeStats: isGoalie ? null : realtimeStats,
			nextWeekGames,
			nextWeekProjectedPoints,
			nextWeekGameProjections: ruledOut
				? calc.gameProjections.map((gp) => ({ ...gp, projectedPoints: 0 }))
				: calc.gameProjections,
			hasBackToBackNextWeek: hasBackToBackGames(nextWeekGames),
			projectionBreakdown: calc.projectionBreakdown,
			hotFormDelta,
		})
	}

	// Sort by Next Week Projected Points descending by default
	projected.sort((a, b) => b.nextWeekProjectedPoints - a.nextWeekProjectedPoints)

	const payload: ESPNFreeAgentsResponse = {
		leagueId: espnData.leagueId,
		nextWeekRange: {
			startDateStr: nextWeekRange.startDateStr,
			endDateStr: nextWeekRange.endDateStr,
		},
		freeAgents: projected.slice(0, 140),
		leagueTeamMetrics,
	}

	return NextResponse.json(payload)
}

export async function GET() {
	try {
		if (!process.env.ESPN_LEAGUE_ID) {
			return NextResponse.json({ needsSetup: true }, { status: 200 })
		}
		return await handleRequest({})
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Failed to load ESPN free agents'
		const status = message.includes('required') ? 400 : message.includes('Unauthorized') ? 401 : 500
		return NextResponse.json({ error: message }, { status })
	}
}

export async function POST(request: Request) {
	try {
		const body = (await request.json()) as ESPNCredentialsInput
		return await handleRequest(body)
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Failed to load ESPN free agents'
		const status = message.includes('required') ? 400 : message.includes('Unauthorized') ? 401 : 500
		return NextResponse.json({ error: message }, { status })
	}
}
