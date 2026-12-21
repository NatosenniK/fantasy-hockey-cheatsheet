import { LeagueTeamMetrics, NHLTeam, TeamMatchupProfile } from './nhl-teams.types'

class NHLTeamAPIPrototype {
	async fetchTeams(): Promise<NHLTeam[]> {
		const response = await fetch('https://api-web.nhle.com/v1/standings/now', {
			next: { revalidate: 300 },
		})
		if (!response.ok) throw new Error('Failed to fetch teams')
		const data = await response.json()
		return data.standings as NHLTeam[]
	}

	async fetchLeagueTeamMetrics(): Promise<LeagueTeamMetrics> {
		try {
			const standings = await this.fetchTeams()
			if (!Array.isArray(standings) || standings.length === 0) {
				return {
					leagueAvgGoalsForPerGame: 3.1,
					leagueAvgGoalsAgainstPerGame: 3.1,
					teams: {},
				}
			}

			let totalGP = 0
			let totalGF = 0
			let totalGA = 0
			const teams: Record<string, TeamMatchupProfile> = {}

			for (const team of standings) {
				const abbrev = team.teamAbbrev?.default
				const gp = team.gamesPlayed || 0
				if (!abbrev || gp <= 0) continue

				totalGP += gp
				totalGF += team.goalFor || 0
				totalGA += team.goalAgainst || 0

				const gfPerGame = (team.goalFor || 0) / gp
				const gaPerGame = (team.goalAgainst || 0) / gp

				const homeGP = team.homeGamesPlayed || (team.homeWins + team.homeLosses + team.homeOtLosses)
				const roadGP = team.roadGamesPlayed || (team.roadWins + team.roadLosses + team.roadOtLosses)
				const l10GP = team.l10GamesPlayed || (team.l10Wins + team.l10Losses + team.l10OtLosses)

				teams[abbrev] = {
					abbrev,
					gamesPlayed: gp,
					goalsForPerGame: gfPerGame,
					goalsAgainstPerGame: gaPerGame,
					homeGoalsForPerGame: homeGP > 0 && team.homeGoalsFor !== undefined ? team.homeGoalsFor / homeGP : gfPerGame,
					homeGoalsAgainstPerGame:
						homeGP > 0 && team.homeGoalsAgainst !== undefined ? team.homeGoalsAgainst / homeGP : gaPerGame,
					roadGoalsForPerGame: roadGP > 0 && team.roadGoalsFor !== undefined ? team.roadGoalsFor / roadGP : gfPerGame,
					roadGoalsAgainstPerGame:
						roadGP > 0 && team.roadGoalsAgainst !== undefined ? team.roadGoalsAgainst / roadGP : gaPerGame,
					l10GoalsForPerGame: l10GP > 0 && team.l10GoalsFor !== undefined ? team.l10GoalsFor / l10GP : gfPerGame,
					l10GoalsAgainstPerGame:
						l10GP > 0 && team.l10GoalsAgainst !== undefined ? team.l10GoalsAgainst / l10GP : gaPerGame,
					winPctg: team.winPctg ?? (team.wins || 0) / gp,
					pointPctg: team.pointPctg ?? 0.5,
				}
			}

			return {
				leagueAvgGoalsForPerGame: totalGP > 0 ? totalGF / totalGP : 3.1,
				leagueAvgGoalsAgainstPerGame: totalGP > 0 ? totalGA / totalGP : 3.1,
				teams,
			}
		} catch (error) {
			console.error('Failed to fetch league team metrics:', error)
			return {
				leagueAvgGoalsForPerGame: 3.1,
				leagueAvgGoalsAgainstPerGame: 3.1,
				teams: {},
			}
		}
	}
}

export const NHLTeamAPI = new NHLTeamAPIPrototype()
