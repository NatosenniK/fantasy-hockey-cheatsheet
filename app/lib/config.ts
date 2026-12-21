import {
	GameLog,
	GoalieProfile,
	GoalieSeasonTotals,
	PlayerProfile,
	SkaterProfile,
	SkaterRealtimeStats,
	SkaterSeasonTotals,
} from './api/external/nhl/nhl-player.types'

export const FEATURES = {
	enableAI: process.env.NEXT_PUBLIC_ENABLE_AI === 'true',
	enableAuth: process.env.NEXT_PUBLIC_ENABLE_AUTH === 'true',
} as const

export interface SkaterScoringWeights {
	goal: number
	assist: number
	plusMinus: number
	pim: number
	shot: number
	powerPlayPoint: number
	shorthandedGoal: number
	shorthandedAssist: number
	hit: number
	blockedShot: number
	defensemanPointBonus: number
}

export interface GoalieScoringWeights {
	win: number
	goalsAgainst: number
	save: number
	shutout: number
	otLoss: number
}

export interface ScoringSettings {
	skater: SkaterScoringWeights
	goalie: GoalieScoringWeights
}

export const DEFAULT_SCORING_SETTINGS: ScoringSettings = {
	skater: {
		goal: 3,
		assist: 2,
		plusMinus: 1,
		pim: 0.1,
		shot: 0.1,
		powerPlayPoint: 1,
		shorthandedGoal: 2,
		shorthandedAssist: 1,
		hit: 0.1,
		blockedShot: 0.2,
		defensemanPointBonus: 1,
	},
	goalie: {
		win: 5,
		goalsAgainst: -1,
		save: 0.2,
		shutout: 3,
		otLoss: 1,
	},
}

export const SCORING_WEIGHTS = DEFAULT_SCORING_SETTINGS

export function calculateSkaterFantasyPoints(
	stats: {
		goals?: number
		assists?: number
		plusMinus?: number
		pim?: number
		shots?: number
		powerPlayPoints?: number
		shorthandedGoals?: number
		shorthandedPoints?: number
		shorthandedAssists?: number
		hits?: number
		blockedShots?: number
	},
	position?: string,
	scoring: ScoringSettings = DEFAULT_SCORING_SETTINGS,
): number {
	const w = scoring.skater
	const goals = stats.goals || 0
	const assists = stats.assists || 0
	const plusMinus = stats.plusMinus || 0
	const pim = stats.pim || 0
	const shots = stats.shots || 0
	const powerPlayPoints = stats.powerPlayPoints || 0
	const shorthandedGoals = stats.shorthandedGoals || 0
	const shorthandedAssists =
		stats.shorthandedAssists !== undefined
			? stats.shorthandedAssists
			: Math.max(0, (stats.shorthandedPoints || 0) - shorthandedGoals)
	const hits = stats.hits || 0
	const blockedShots = stats.blockedShots || 0

	let total =
		goals * w.goal +
		assists * w.assist +
		plusMinus * w.plusMinus +
		pim * w.pim +
		shots * w.shot +
		powerPlayPoints * w.powerPlayPoint +
		shorthandedGoals * w.shorthandedGoal +
		shorthandedAssists * w.shorthandedAssist +
		hits * w.hit +
		blockedShots * w.blockedShot

	if (position === 'D') {
		total += (goals + assists) * w.defensemanPointBonus
	}

	return total
}

export function calculateGoalieFantasyPoints(
	stats: {
		wins?: number
		otLosses?: number
		goalsAgainst?: number
		saves?: number
		shutOuts?: number
		shutouts?: number
	},
	scoring: ScoringSettings = DEFAULT_SCORING_SETTINGS,
): number {
	const w = scoring.goalie
	const wins = stats.wins || 0
	const otLosses = stats.otLosses || 0
	const goalsAgainst = stats.goalsAgainst || 0
	const saves = stats.saves || 0
	const shutouts = stats.shutOuts ?? stats.shutouts ?? 0

	return (
		wins * w.win +
		otLosses * w.otLoss +
		goalsAgainst * w.goalsAgainst +
		saves * w.save +
		shutouts * w.shutout
	)
}

export function calculateGameLogFantasyPoints(
	game: GameLog,
	position: string,
	scoring: ScoringSettings = DEFAULT_SCORING_SETTINGS,
): number {
	if (position === 'G') {
		const saves = Math.max(0, (game.shotsAgainst || 0) - (game.goalsAgainst || 0))
		return calculateGoalieFantasyPoints(
			{
				wins: game.decision === 'W' ? 1 : 0,
				otLosses: game.decision === 'O' ? 1 : 0,
				goalsAgainst: game.goalsAgainst || 0,
				saves,
				shutouts: game.shutouts || 0,
			},
			scoring,
		)
	}

	return calculateSkaterFantasyPoints(game, position, scoring)
}

export function calculateSeasonFantasyPoints(
	player: PlayerProfile,
	scoring: ScoringSettings = DEFAULT_SCORING_SETTINGS,
	realtimeStats?: SkaterRealtimeStats | null,
): {
	totalPoints: number
	pointsPerGame: number
	gamesPlayed: number
} {
	if (player.position === 'G') {
		const goalie = player as GoalieProfile
		const sub = goalie.featuredStats?.regularSeason?.subSeason
		if (!sub || !sub.gamesPlayed) {
			return { totalPoints: 0, pointsPerGame: 0, gamesPlayed: 0 }
		}
		const estimatedGA = (sub.goalsAgainstAvg || 0) * sub.gamesPlayed
		const savePct = sub.savePctg || 0
		const estimatedSaves = savePct > 0 && savePct < 1 ? (estimatedGA * savePct) / (1 - savePct) : 0
		const totalPoints = calculateGoalieFantasyPoints(
			{
				wins: sub.wins,
				otLosses: sub.otLosses,
				goalsAgainst: estimatedGA,
				saves: estimatedSaves,
				shutouts: sub.shutouts,
			},
			scoring,
		)
		return {
			totalPoints,
			pointsPerGame: totalPoints / sub.gamesPlayed,
			gamesPlayed: sub.gamesPlayed,
		}
	}

	const skater = player as SkaterProfile
	const sub = skater.featuredStats?.regularSeason?.subSeason
	if (!sub || !sub.gamesPlayed) {
		return { totalPoints: 0, pointsPerGame: 0, gamesPlayed: 0 }
	}
	const totalPoints = calculateSkaterFantasyPoints(
		{
			...sub,
			hits: realtimeStats?.hits || 0,
			blockedShots: realtimeStats?.blockedShots || 0,
		},
		player.position,
		scoring,
	)
	return {
		totalPoints,
		pointsPerGame: totalPoints / sub.gamesPlayed,
		gamesPlayed: sub.gamesPlayed,
	}
}

export function mergeFranchiseStats<T extends SkaterSeasonTotals | GoalieSeasonTotals>(
	prevStats: { [teamAbbrev: string]: T },
	opponentAbbrev: string,
	isGoalie: boolean,
): T | null {
	if (opponentAbbrev !== 'UTA') {
		return prevStats[opponentAbbrev] || null
	}

	const utaStats = prevStats['UTA']
	const ariStats = prevStats['ARI']

	if (utaStats && !ariStats) return utaStats
	if (!utaStats && ariStats) return ariStats
	if (!utaStats && !ariStats) return null

	if (isGoalie) {
		const u = utaStats as GoalieSeasonTotals
		const a = ariStats as GoalieSeasonTotals
		const saves = u.saves + a.saves
		const goalsAgainst = u.goalsAgainst + a.goalsAgainst
		const totalShots = saves + goalsAgainst
		return {
			gamesPlayed: u.gamesPlayed + a.gamesPlayed,
			wins: u.wins + a.wins,
			losses: u.losses + a.losses,
			otLosses: u.otLosses + a.otLosses,
			shutOuts: u.shutOuts + a.shutOuts,
			goalsAgainst,
			saves,
			savePctg: totalShots > 0 ? saves / totalShots : 0,
		} as T
	}

	const u = utaStats as SkaterSeasonTotals
	const a = ariStats as SkaterSeasonTotals
	return {
		gamesPlayed: u.gamesPlayed + a.gamesPlayed,
		goals: u.goals + a.goals,
		assists: u.assists + a.assists,
		points: u.points + a.points,
		shots: u.shots + a.shots,
		pim: u.pim + a.pim,
		plusMinus: u.plusMinus + a.plusMinus,
		powerPlayPoints: u.powerPlayPoints + a.powerPlayPoints,
		shorthandedGoals: u.shorthandedGoals + a.shorthandedGoals,
		shorthandedPoints: u.shorthandedPoints + a.shorthandedPoints,
		shorthandedAssists: u.shorthandedAssists + a.shorthandedAssists,
	} as T
}
