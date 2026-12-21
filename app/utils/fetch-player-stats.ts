import { NHLPlayerAPI } from '../lib/api/external/nhl/nhl-player.api'
import { NHLTeamAPI } from '../lib/api/external/nhl/nhl-teams.api'
import { SkaterSeasonTotals, GoalieSeasonTotals } from '../lib/api/external/nhl/nhl-player.types'
import { PlayerStatCalcUtil } from './calculate-stats.util'
import { RoundingService } from './rounding-util'

export async function FetchPlayerStats(playerId: number, recentGames: number | null, playerTeamAbbrev: string) {
	const recentWindow = recentGames ?? 10
	const isFullSeasonWindow = recentWindow === 0

	// Fetch profile, upcoming schedule, and live team matchup metrics in parallel
	const [playerProfile, upcomingGames, leagueTeamMetrics] = await Promise.all([
		NHLPlayerAPI.fetchPlayerStats(playerId),
		NHLPlayerAPI.fetchWeekUpcomingGames(playerTeamAbbrev),
		NHLTeamAPI.fetchLeagueTeamMetrics(),
	])

	const isGoalie = playerProfile.position === 'G'

	// Fetch career matchup history + skater hits/blocks/TOI in parallel
	const [careerStats, realtimeStats] = await Promise.all([
		NHLPlayerAPI.fetchCareerStatsVsTeams(playerId, 2, playerProfile),
		isGoalie ? Promise.resolve(null) : NHLPlayerAPI.fetchSkaterRealtimeStats(playerId),
	])

	const allCurrentSeasonLogs =
		careerStats.currentSeasonGameLogs.length > 0
			? careerStats.currentSeasonGameLogs
			: await NHLPlayerAPI.fetchRecentGames(playerId)

	const recentPerformance =
		!isFullSeasonWindow && recentWindow > 0 ? allCurrentSeasonLogs.slice(0, recentWindow) : allCurrentSeasonLogs

	if (careerStats.position === 'Skater') {
		const prevStats: { [teamAbbrev: string]: SkaterSeasonTotals } = careerStats.stats
		const calcResult = PlayerStatCalcUtil.calculateSkater(
			playerProfile,
			upcomingGames,
			prevStats,
			recentPerformance,
			{
				realtimeStats,
				leagueTeamMetrics,
				isFullSeasonWindow,
			},
		)

		return {
			playerProfile,
			games: upcomingGames,
			prevStats,
			recentPerformance,
			allCurrentSeasonLogs,
			recentWindow,
			realtimeStats,
			leagueTeamMetrics,
			expectedWeeklyPointTotal: RoundingService.roundToDecimal(calcResult.expectedWeeklyPointTotal, 2),
			weekProjections: calcResult.weekProjections,
			gameProjections: calcResult.gameProjections,
			projectionBreakdown: calcResult.projectionBreakdown,
		}
	} else {
		const prevStats: { [teamAbbrev: string]: GoalieSeasonTotals } = careerStats.stats
		const calcResult = PlayerStatCalcUtil.calculateGoalie(
			playerProfile,
			upcomingGames,
			prevStats,
			recentPerformance,
			{
				leagueTeamMetrics,
				isFullSeasonWindow,
			},
		)

		return {
			playerProfile,
			games: upcomingGames,
			prevStats,
			recentPerformance,
			allCurrentSeasonLogs,
			recentWindow,
			realtimeStats: null,
			leagueTeamMetrics,
			expectedWeeklyPointTotal: RoundingService.roundToDecimal(calcResult.expectedWeeklyPointTotal, 2),
			weekProjections: calcResult.weekProjections,
			gameProjections: calcResult.gameProjections,
			projectionBreakdown: calcResult.projectionBreakdown,
		}
	}
}
