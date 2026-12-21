export interface NHLTeam {
	gamesPlayed: number
	wins: number
	losses: number
	otLosses: number
	points: number
	pointPctg: number
	winPctg?: number
	regulationWins: number
	regulationPlusOtWins: number
	teamAbbrev?: {
		default: string
	}
	teamName: {
		default: string
	}
	teamCommonName: {
		default: string
	}
	teamLogo: string
	goalAgainst: number
	goalFor: number
	goalsForPctg?: number
	goalDifferential: number
	homeGamesPlayed?: number
	homeGoalsFor?: number
	homeGoalsAgainst?: number
	homeLosses: number
	homeWins: number
	homeOtLosses: number
	roadGamesPlayed?: number
	roadGoalsFor?: number
	roadGoalsAgainst?: number
	roadLosses: number
	roadWins: number
	roadOtLosses: number
	shootoutWins: number
	shootoutLosses: number
	l10GamesPlayed?: number
	l10GoalsFor?: number
	l10GoalsAgainst?: number
	l10Wins: number
	l10Losses: number
	l10OtLosses: number
	streakCode: string
	streakCount: number
}

export interface TeamMatchupProfile {
	abbrev: string
	gamesPlayed: number
	goalsForPerGame: number
	goalsAgainstPerGame: number
	homeGoalsForPerGame: number
	homeGoalsAgainstPerGame: number
	roadGoalsForPerGame: number
	roadGoalsAgainstPerGame: number
	l10GoalsForPerGame: number
	l10GoalsAgainstPerGame: number
	winPctg: number
	pointPctg: number
}

export interface LeagueTeamMetrics {
	leagueAvgGoalsForPerGame: number
	leagueAvgGoalsAgainstPerGame: number
	teams: Record<string, TeamMatchupProfile>
}
