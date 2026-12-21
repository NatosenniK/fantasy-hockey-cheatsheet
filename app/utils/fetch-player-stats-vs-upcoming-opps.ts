import { Games, PlayerProfile, PrevStats, SeasonTotals } from '../lib/api/external/nhl/nhl-player.types'
import { mergeFranchiseStats } from '../lib/config'

export function GetPlayerStatsAgainstUpcomingOpponents(
	upcomingGames: Games,
	prevStats: PrevStats,
	playerProfile: PlayerProfile,
): { opponent: string; stats: SeasonTotals }[] {
	const playerTeamAbbrev = playerProfile.currentTeamAbbrev
	const isGoalie = playerProfile.position === 'G'

	return upcomingGames
		.map((game) => {
			const opponentAbbrev =
				game.homeTeam.abbrev === playerTeamAbbrev ? game.awayTeam.abbrev : game.homeTeam.abbrev
			const mergedStats = opponentAbbrev ? mergeFranchiseStats(prevStats, opponentAbbrev, isGoalie) : null
			return opponentAbbrev && mergedStats ? { opponent: opponentAbbrev, stats: mergedStats } : null
		})
		.filter((gameStats): gameStats is { opponent: string; stats: SeasonTotals } => gameStats !== null)
}
