import {
	GameLogs,
	Games,
	GoalieProfile,
	GoalieSeasonTotals,
	PlayerProfile,
	SkaterProfile,
	SkaterRealtimeStats,
	SkaterSeasonTotals,
} from '../lib/api/external/nhl/nhl-player.types'
import { LeagueTeamMetrics } from '../lib/api/external/nhl/nhl-teams.types'
import {
	DEFAULT_SCORING_SETTINGS,
	ScoringSettings,
	calculateGameLogFantasyPoints,
	calculateGoalieFantasyPoints,
	calculateSkaterFantasyPoints,
	mergeFranchiseStats,
} from '../lib/config'
import { GameProjection, ProjectionBreakdown } from '../lib/types/custom.types'
import { DateService } from './date.util'
import { RoundingService } from './rounding-util'

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value))
}

function parseToiToSeconds(toi?: string): number {
	if (!toi) return 0
	const parts = toi.split(':').map(Number)
	if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
		return parts[0] * 60 + parts[1]
	}
	return 0
}

function getDynamicWeights(seasonGames: number, hasRecent: boolean, hasCareer: boolean, isFullSeasonWindow: boolean) {
	let wSeason = 0
	let wRecent = 0
	let wCareer = 0

	if (isFullSeasonWindow) {
		wSeason = seasonGames > 0 ? 0.85 : 0
		wRecent = 0
		wCareer = hasCareer ? 0.15 : 0
	} else if (seasonGames >= 20) {
		wSeason = 0.6
		wRecent = hasRecent ? 0.25 : 0
		wCareer = hasCareer ? 0.15 : 0
	} else if (seasonGames >= 10) {
		wSeason = 0.5
		wRecent = hasRecent ? 0.25 : 0
		wCareer = hasCareer ? 0.25 : 0
	} else if (seasonGames > 0) {
		wSeason = 0.35
		wRecent = hasRecent ? 0.25 : 0
		wCareer = hasCareer ? 0.4 : 0
	} else {
		wSeason = 0
		wRecent = hasRecent ? 0.4 : 0
		wCareer = hasCareer ? 0.6 : 0
	}

	const total = wSeason + wRecent + wCareer
	if (total <= 0) {
		return { season: 0, recent: 0, career: 0 }
	}
	return {
		season: wSeason / total,
		recent: wRecent / total,
		career: wCareer / total,
	}
}

export interface SkaterCalcOptions {
	realtimeStats?: SkaterRealtimeStats | null
	leagueTeamMetrics?: LeagueTeamMetrics
	scoring?: ScoringSettings
	isFullSeasonWindow?: boolean
}

export interface GoalieCalcOptions {
	leagueTeamMetrics?: LeagueTeamMetrics
	scoring?: ScoringSettings
	startsOverride?: number | null
	isFullSeasonWindow?: boolean
}

interface SkaterRateLine {
	goals: number
	assists: number
	points: number
	plusMinus: number
	pim: number
	shots: number
	powerPlayPoints: number
	shorthandedGoals: number
	shorthandedAssists: number
	hits: number
	blockedShots: number
}

interface GoalieRateLine {
	wins: number
	losses: number
	otLosses: number
	shutOuts: number
	goalsAgainst: number
	saves: number
}

class PlayerStatCalculationUtilityPrototype {
	calculateSkater(
		playerProfile: PlayerProfile,
		games: Games,
		prevStats: { [teamAbbrev: string]: SkaterSeasonTotals },
		recentPerformance: GameLogs,
		options: SkaterCalcOptions = {},
	) {
		const scoring = options.scoring ?? DEFAULT_SCORING_SETTINGS
		const realtime = options.realtimeStats ?? null
		const leagueMetrics = options.leagueTeamMetrics
		const isFullSeasonWindow = options.isFullSeasonWindow ?? false

		const skater = playerProfile as SkaterProfile
		const subSeason = skater.featuredStats?.regularSeason?.subSeason
		const careerReg = skater.careerTotals?.regularSeason

		const seasonGP = subSeason?.gamesPlayed || 0
		const careerGP = careerReg?.gamesPlayed || 0
		const recentGP = recentPerformance?.length || 0

		// Real-time Hits & Blocks per game (not available in game-log endpoint)
		const realtimeGP = realtime?.gamesPlayed || 0
		const hitsPerGame = realtimeGP > 0 && realtime ? realtime.hits / realtimeGP : 0
		const blocksPerGame = realtimeGP > 0 && realtime ? realtime.blockedShots / realtimeGP : 0

		// TOI trend adjustment (detects line promotions / reduced roles)
		let toiTrendPct = 0
		let toiFactor = 1
		if (recentGP > 0 && realtime && realtime.timeOnIcePerGame > 0) {
			const recentToiSamples = recentPerformance.map((g) => parseToiToSeconds(g.toi)).filter((s) => s > 0)
			if (recentToiSamples.length > 0) {
				const avgRecentToi = recentToiSamples.reduce((a, b) => a + b, 0) / recentToiSamples.length
				const toiRatio = avgRecentToi / realtime.timeOnIcePerGame
				toiTrendPct = RoundingService.roundToDecimal((toiRatio - 1) * 100, 1)
				toiFactor = clamp(1 + (toiRatio - 1) * 0.35, 0.94, 1.08)
			}
		}

		// 1. Current season per-game rate line
		const seasonRate: SkaterRateLine =
			seasonGP > 0 && subSeason
				? {
						goals: (subSeason.goals || 0) / seasonGP,
						assists: (subSeason.assists || 0) / seasonGP,
						points: ((subSeason.goals || 0) + (subSeason.assists || 0)) / seasonGP,
						plusMinus: (subSeason.plusMinus || 0) / seasonGP,
						pim: (subSeason.pim || 0) / seasonGP,
						shots: (subSeason.shots || 0) / seasonGP,
						powerPlayPoints: (subSeason.powerPlayPoints || 0) / seasonGP,
						shorthandedGoals: (subSeason.shorthandedGoals || 0) / seasonGP,
						shorthandedAssists:
							Math.max(0, (subSeason.shorthandedPoints || 0) - (subSeason.shorthandedGoals || 0)) /
							seasonGP,
						hits: hitsPerGame,
						blockedShots: blocksPerGame,
					}
				: {
						goals: 0,
						assists: 0,
						points: 0,
						plusMinus: 0,
						pim: 0,
						shots: 0,
						powerPlayPoints: 0,
						shorthandedGoals: 0,
						shorthandedAssists: 0,
						hits: hitsPerGame,
						blockedShots: blocksPerGame,
					}

		// 2. Recent form per-game rate line
		const recentRate: SkaterRateLine = {
			goals: 0,
			assists: 0,
			points: 0,
			plusMinus: 0,
			pim: 0,
			shots: 0,
			powerPlayPoints: 0,
			shorthandedGoals: 0,
			shorthandedAssists: 0,
			hits: hitsPerGame,
			blockedShots: blocksPerGame,
		}

		let rawRecentAvgFP = 0
		if (recentGP > 0) {
			let recentTotalFP = 0
			for (const game of recentPerformance) {
				recentTotalFP +=
					calculateGameLogFantasyPoints(game, playerProfile.position, scoring) +
					hitsPerGame * scoring.skater.hit +
					blocksPerGame * scoring.skater.blockedShot

				const g = game.goals || 0
				const a = game.assists || 0
				const shG = game.shorthandedGoals || 0
				const shA = Math.max(0, (game.shorthandedPoints || 0) - shG)

				recentRate.goals += g
				recentRate.assists += a
				recentRate.points += g + a
				recentRate.plusMinus += game.plusMinus || 0
				recentRate.pim += game.pim || 0
				recentRate.shots += game.shots || 0
				recentRate.powerPlayPoints += game.powerPlayPoints || 0
				recentRate.shorthandedGoals += shG
				recentRate.shorthandedAssists += shA
			}

			rawRecentAvgFP = recentTotalFP / recentGP
			recentRate.goals /= recentGP
			recentRate.assists /= recentGP
			recentRate.points /= recentGP
			recentRate.plusMinus /= recentGP
			recentRate.pim /= recentGP
			recentRate.shots /= recentGP
			recentRate.powerPlayPoints /= recentGP
			recentRate.shorthandedGoals /= recentGP
			recentRate.shorthandedAssists /= recentGP
		}

		// 3. Career baseline per-game rate line
		const careerRate: SkaterRateLine =
			careerGP > 0 && careerReg
				? {
						goals: (careerReg.goals || 0) / careerGP,
						assists: (careerReg.assists || 0) / careerGP,
						points: ((careerReg.goals || 0) + (careerReg.assists || 0)) / careerGP,
						plusMinus: (careerReg.plusMinus || 0) / careerGP,
						pim: (careerReg.pim || 0) / careerGP,
						shots: (careerReg.shots || 0) / careerGP,
						powerPlayPoints: (careerReg.powerPlayPoints || 0) / careerGP,
						shorthandedGoals: (careerReg.shorthandedGoals || 0) / careerGP,
						shorthandedAssists:
							Math.max(0, (careerReg.shorthandedPoints || 0) - (careerReg.shorthandedGoals || 0)) /
							careerGP,
						hits: hitsPerGame,
						blockedShots: blocksPerGame,
					}
				: { ...seasonRate }

		const weights = getDynamicWeights(seasonGP, recentGP > 0, careerGP > 0, isFullSeasonWindow)

		const blend = (s: number, r: number, c: number) => s * weights.season + r * weights.recent + c * weights.career

		// Stabilize plus/minus heavily toward current season & career (short-window +/- is extreme noise)
		const stabilizedPlusMinus =
			seasonGP > 0 && recentGP > 0
				? seasonRate.plusMinus * 0.7 + recentRate.plusMinus * 0.15 + careerRate.plusMinus * 0.15
				: blend(seasonRate.plusMinus, recentRate.plusMinus, careerRate.plusMinus)

		const baseRate: SkaterRateLine = {
			goals: blend(seasonRate.goals, recentRate.goals, careerRate.goals),
			assists: blend(seasonRate.assists, recentRate.assists, careerRate.assists),
			points: blend(seasonRate.points, recentRate.points, careerRate.points),
			plusMinus: stabilizedPlusMinus,
			pim: blend(seasonRate.pim, recentRate.pim, careerRate.pim),
			shots: blend(seasonRate.shots, recentRate.shots, careerRate.shots),
			powerPlayPoints: blend(seasonRate.powerPlayPoints, recentRate.powerPlayPoints, careerRate.powerPlayPoints),
			shorthandedGoals: blend(
				seasonRate.shorthandedGoals,
				recentRate.shorthandedGoals,
				careerRate.shorthandedGoals,
			),
			shorthandedAssists: blend(
				seasonRate.shorthandedAssists,
				recentRate.shorthandedAssists,
				careerRate.shorthandedAssists,
			),
			hits: hitsPerGame,
			blockedShots: blocksPerGame,
		}

		// Career baseline FP without peripherals (for fair comparison with career-vs-opponent)
		const careerCoreFPPerGame =
			careerGP > 0 && careerReg
				? calculateSkaterFantasyPoints(careerReg, playerProfile.position, scoring) / careerGP
				: 0

		const leagueAvgGA = leagueMetrics?.leagueAvgGoalsAgainstPerGame || 3.1

		const weekProjections: SkaterSeasonTotals = {
			gamesPlayed: games.length,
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
			hits: 0,
			blockedShots: 0,
		}

		const gameProjections: GameProjection[] = []
		let expectedWeeklyPointTotal = 0

		for (const game of games) {
			const isHome = game.homeTeam.abbrev === playerProfile.currentTeamAbbrev
			const opponentAbbrev = isHome ? game.awayTeam.abbrev : game.homeTeam.abbrev
			const oppTeam = leagueMetrics?.teams?.[opponentAbbrev]

			// Opponent live defensive strength (overall + home/road split + recent L10)
			let defenseFactor = 1
			let oppEffectiveGA = leagueAvgGA
			if (oppTeam) {
				const oppLocationGA = isHome ? oppTeam.roadGoalsAgainstPerGame : oppTeam.homeGoalsAgainstPerGame
				oppEffectiveGA =
					oppTeam.goalsAgainstPerGame * 0.5 + oppLocationGA * 0.25 + oppTeam.l10GoalsAgainstPerGame * 0.25
				const oppRatio = oppEffectiveGA / leagueAvgGA
				defenseFactor = clamp(1 + (oppRatio - 1) * 0.6, 0.84, 1.18)
			}

			// Home ice edge
			const homeFactor = isHome ? 1.03 : 0.97

			// Gentle career-vs-opponent nudge when sample >= 5 games
			let careerNudge = 1
			const oppCareerStats = prevStats ? mergeFranchiseStats(prevStats, opponentAbbrev, false) : null
			if (oppCareerStats && oppCareerStats.gamesPlayed >= 5 && careerCoreFPPerGame > 0.5) {
				const oppCareerFPPerGame =
					calculateSkaterFantasyPoints(oppCareerStats, playerProfile.position, scoring) /
					oppCareerStats.gamesPlayed
				const ratio = oppCareerFPPerGame / careerCoreFPPerGame
				careerNudge = clamp(1 + (ratio - 1) * 0.15, 0.94, 1.06)
			}

			const gameMultiplier = clamp(defenseFactor * homeFactor * careerNudge * toiFactor, 0.8, 1.25)

			// Project statline for this game
			const gGoals = baseRate.goals * gameMultiplier
			const gAssists = baseRate.assists * gameMultiplier
			const gPoints = gGoals + gAssists
			const gShots = baseRate.shots * clamp(1 + (gameMultiplier - 1) * 0.6, 0.88, 1.14)
			const gPpp = baseRate.powerPlayPoints * gameMultiplier
			const gShg = baseRate.shorthandedGoals * gameMultiplier
			const gSha = baseRate.shorthandedAssists * gameMultiplier
			const gPim = baseRate.pim
			const gHits = baseRate.hits * clamp(toiFactor, 0.94, 1.06)
			const gBlocks = baseRate.blockedShots * clamp(toiFactor, 0.94, 1.06)

			// Shift +/- gently by opponent goal-differential environment
			const oppDiffShift = oppTeam ? clamp((oppEffectiveGA - oppTeam.goalsForPerGame) * 0.08, -0.2, 0.2) : 0
			const gPlusMinus = baseRate.plusMinus + oppDiffShift + (isHome ? 0.04 : -0.04)

			const gameProjectedPoints = calculateSkaterFantasyPoints(
				{
					goals: gGoals,
					assists: gAssists,
					plusMinus: gPlusMinus,
					pim: gPim,
					shots: gShots,
					powerPlayPoints: gPpp,
					shorthandedGoals: gShg,
					shorthandedAssists: gSha,
					hits: gHits,
					blockedShots: gBlocks,
				},
				playerProfile.position,
				scoring,
			)

			expectedWeeklyPointTotal += gameProjectedPoints

			weekProjections.goals += gGoals
			weekProjections.assists += gAssists
			weekProjections.points += gPoints
			weekProjections.plusMinus += gPlusMinus
			weekProjections.pim += gPim
			weekProjections.shots += gShots
			weekProjections.powerPlayPoints += gPpp
			weekProjections.shorthandedGoals += gShg
			weekProjections.shorthandedPoints += gShg + gSha
			weekProjections.shorthandedAssists += gSha
			weekProjections.hits = (weekProjections.hits || 0) + gHits
			weekProjections.blockedShots = (weekProjections.blockedShots || 0) + gBlocks

			const matchupRating: 'Favorable' | 'Neutral' | 'Tough' =
				gameMultiplier >= 1.05 ? 'Favorable' : gameMultiplier <= 0.95 ? 'Tough' : 'Neutral'

			const matchupNote = oppTeam
				? `${opponentAbbrev} allows ${oppEffectiveGA.toFixed(2)} GA/G • ${isHome ? 'Home' : 'Away'}`
				: `${isHome ? 'Home' : 'Away'} matchup`

			gameProjections.push({
				gameId: String(game.id),
				opponentAbbrev,
				isHome,
				projectedPoints: RoundingService.roundToDecimal(gameProjectedPoints, 2),
				matchupMultiplier: RoundingService.roundToDecimal(gameMultiplier, 2),
				matchupRating,
				matchupNote,
			})
		}

		const seasonAvgPerGame =
			seasonGP > 0 ? calculateSkaterFantasyPoints(seasonRate, playerProfile.position, scoring) : 0

		const roundedProjections: SkaterSeasonTotals = {
			gamesPlayed: weekProjections.gamesPlayed,
			goals: RoundingService.roundToDecimal(weekProjections.goals, 2),
			assists: RoundingService.roundToDecimal(weekProjections.assists, 2),
			points: RoundingService.roundToDecimal(weekProjections.points, 2),
			plusMinus: RoundingService.roundToDecimal(weekProjections.plusMinus, 2),
			pim: RoundingService.roundToDecimal(weekProjections.pim, 2),
			shots: RoundingService.roundToDecimal(weekProjections.shots, 2),
			powerPlayPoints: RoundingService.roundToDecimal(weekProjections.powerPlayPoints, 2),
			shorthandedGoals: RoundingService.roundToDecimal(weekProjections.shorthandedGoals, 2),
			shorthandedPoints: RoundingService.roundToDecimal(weekProjections.shorthandedPoints, 2),
			shorthandedAssists: RoundingService.roundToDecimal(weekProjections.shorthandedAssists, 2),
			hits: RoundingService.roundToDecimal(weekProjections.hits || 0, 2),
			blockedShots: RoundingService.roundToDecimal(weekProjections.blockedShots || 0, 2),
		}

		const projectionBreakdown: ProjectionBreakdown = {
			seasonAvgPerGame: RoundingService.roundToDecimal(seasonAvgPerGame, 2),
			recentAvgPerGame: RoundingService.roundToDecimal(rawRecentAvgFP, 2),
			projectedPerGame: RoundingService.roundToDecimal(
				games.length > 0 ? expectedWeeklyPointTotal / games.length : 0,
				2,
			),
			teamGamesThisWeek: games.length,
			hasRealtimePeripherals: realtimeGP > 0,
			hitsPerGame: RoundingService.roundToDecimal(hitsPerGame, 2),
			blocksPerGame: RoundingService.roundToDecimal(blocksPerGame, 2),
			toiTrendPct,
			weightsUsed: {
				season: Math.round(weights.season * 100),
				recent: Math.round(weights.recent * 100),
				career: Math.round(weights.career * 100),
			},
		}

		return {
			recentPerformance,
			expectedWeeklyPointTotal: RoundingService.roundToDecimal(expectedWeeklyPointTotal, 2),
			weekProjections: roundedProjections,
			gameProjections,
			projectionBreakdown,
		}
	}

	calculateGoalie(
		playerProfile: PlayerProfile,
		games: Games,
		prevStats: { [teamAbbrev: string]: GoalieSeasonTotals },
		recentPerformance: GameLogs,
		options: GoalieCalcOptions = {},
	) {
		const scoring = options.scoring ?? DEFAULT_SCORING_SETTINGS
		const leagueMetrics = options.leagueTeamMetrics
		const isFullSeasonWindow = options.isFullSeasonWindow ?? false

		const goalie = playerProfile as GoalieProfile
		const subSeason = goalie.featuredStats?.regularSeason?.subSeason
		const careerReg = goalie.careerTotals?.regularSeason

		// Find exact current-season NHL row(s) in seasonTotals for gamesStarted & shotsAgainst
		const currentSeasonId = DateService.getCurrentNHLSeason()
		const currentSeasonRows = (playerProfile.seasonTotals ?? []).filter(
			(s) => s.leagueAbbrev === 'NHL' && s.gameTypeId === 2 && String(s.season) === currentSeasonId,
		)

		let seasonGP = 0
		let seasonGS = 0
		let seasonWins = 0
		let seasonLosses = 0
		let seasonOtLosses = 0
		let seasonShutouts = 0
		let seasonGA = 0
		let seasonSaves = 0

		if (currentSeasonRows.length > 0) {
			for (const row of currentSeasonRows) {
				seasonGP += row.gamesPlayed || 0
				seasonGS += row.gamesStarted || 0
				seasonWins += row.wins || 0
				seasonLosses += row.losses || 0
				seasonOtLosses += row.otLosses || 0
				seasonShutouts += row.shutouts || 0
				const ga = row.goalsAgainst || 0
				const sa = row.shotsAgainst || 0
				seasonGA += ga
				seasonSaves += Math.max(0, sa - ga)
			}
		} else if (subSeason && subSeason.gamesPlayed > 0) {
			seasonGP = subSeason.gamesPlayed
			seasonGS = subSeason.gamesPlayed
			seasonWins = subSeason.wins || 0
			seasonLosses = subSeason.losses || 0
			seasonOtLosses = subSeason.otLosses || 0
			seasonShutouts = subSeason.shutouts || 0
			seasonGA = (subSeason.goalsAgainstAvg || 2.8) * seasonGP
			const svPct = subSeason.savePctg || 0.905
			seasonSaves = svPct > 0 && svPct < 1 ? (seasonGA * svPct) / (1 - svPct) : 26 * seasonGP
		}

		const careerGP = careerReg?.gamesPlayed || 0
		const recentGP = recentPerformance?.length || 0

		const seasonRate: GoalieRateLine =
			seasonGP > 0
				? {
						wins: seasonWins / seasonGP,
						losses: seasonLosses / seasonGP,
						otLosses: seasonOtLosses / seasonGP,
						shutOuts: seasonShutouts / seasonGP,
						goalsAgainst: seasonGA / seasonGP,
						saves: seasonSaves / seasonGP,
					}
				: { wins: 0.45, losses: 0.4, otLosses: 0.1, shutOuts: 0.05, goalsAgainst: 2.9, saves: 26 }

		const recentRate: GoalieRateLine = {
			wins: 0,
			losses: 0,
			otLosses: 0,
			shutOuts: 0,
			goalsAgainst: 0,
			saves: 0,
		}

		let rawRecentAvgFP = 0
		if (recentGP > 0) {
			let totalRecentFP = 0
			for (const game of recentPerformance) {
				totalRecentFP += calculateGameLogFantasyPoints(game, 'G', scoring)
				const ga = game.goalsAgainst || 0
				const saves = Math.max(0, (game.shotsAgainst || 0) - ga)
				recentRate.wins += game.decision === 'W' ? 1 : 0
				recentRate.losses += game.decision === 'L' ? 1 : 0
				recentRate.otLosses += game.decision === 'O' ? 1 : 0
				recentRate.shutOuts += game.shutouts ? 1 : 0
				recentRate.goalsAgainst += ga
				recentRate.saves += saves
			}
			rawRecentAvgFP = totalRecentFP / recentGP
			recentRate.wins /= recentGP
			recentRate.losses /= recentGP
			recentRate.otLosses /= recentGP
			recentRate.shutOuts /= recentGP
			recentRate.goalsAgainst /= recentGP
			recentRate.saves /= recentGP
		}

		const careerRate: GoalieRateLine =
			careerGP > 0 && careerReg
				? {
						wins: (careerReg.wins || 0) / careerGP,
						losses: (careerReg.losses || 0) / careerGP,
						otLosses: (careerReg.otLosses || 0) / careerGP,
						shutOuts: (careerReg.shutouts || 0) / careerGP,
						goalsAgainst: (careerReg.goalsAgainst || 0) / careerGP,
						saves: Math.max(0, (careerReg.shotsAgainst || 0) - (careerReg.goalsAgainst || 0)) / careerGP,
					}
				: { ...seasonRate }

		const weights = getDynamicWeights(seasonGP, recentGP > 0, careerGP > 0, isFullSeasonWindow)
		const blend = (s: number, r: number, c: number) => s * weights.season + r * weights.recent + c * weights.career

		const baseRate: GoalieRateLine = {
			wins: blend(seasonRate.wins, recentRate.wins, careerRate.wins),
			losses: blend(seasonRate.losses, recentRate.losses, careerRate.losses),
			otLosses: blend(seasonRate.otLosses, recentRate.otLosses, careerRate.otLosses),
			shutOuts: blend(seasonRate.shutOuts, recentRate.shutOuts, careerRate.shutOuts),
			goalsAgainst: blend(seasonRate.goalsAgainst, recentRate.goalsAgainst, careerRate.goalsAgainst),
			saves: blend(seasonRate.saves, recentRate.saves, careerRate.saves),
		}

		// Estimate realistic start share from team games played
		const ownTeam = leagueMetrics?.teams?.[playerProfile.currentTeamAbbrev]
		const rawStartShare =
			ownTeam && ownTeam.gamesPlayed > 0 && seasonGS > 0 ? seasonGS / ownTeam.gamesPlayed : 0.62
		const startShare = clamp(rawStartShare, 0.25, 0.85)
		const autoProjectedStarts = RoundingService.roundToDecimal(
			clamp(games.length * startShare, 0, games.length),
			1,
		)
		const projectedStarts =
			options.startsOverride !== undefined && options.startsOverride !== null
				? clamp(options.startsOverride, 0, games.length)
				: autoProjectedStarts
		const perGameStartFactor = games.length > 0 ? projectedStarts / games.length : 0

		const leagueAvgGF = leagueMetrics?.leagueAvgGoalsForPerGame || 3.1

		const weekProjections: GoalieSeasonTotals = {
			gamesPlayed: projectedStarts,
			wins: 0,
			losses: 0,
			otLosses: 0,
			shutOuts: 0,
			goalsAgainst: 0,
			saves: 0,
			savePctg: 0,
		}

		const gameProjections: GameProjection[] = []
		let expectedWeeklyPointTotal = 0
		let sumPerStartFP = 0

		for (const game of games) {
			const isHome = game.homeTeam.abbrev === playerProfile.currentTeamAbbrev
			const opponentAbbrev = isHome ? game.awayTeam.abbrev : game.homeTeam.abbrev
			const oppTeam = leagueMetrics?.teams?.[opponentAbbrev]

			let oppEffectiveGF = leagueAvgGF
			let gaFactor = 1
			let shotsFactor = 1
			let winBoost = isHome ? 0.04 : -0.04

			if (oppTeam) {
				const oppLocationGF = isHome ? oppTeam.roadGoalsForPerGame : oppTeam.homeGoalsForPerGame
				oppEffectiveGF = oppTeam.goalsForPerGame * 0.5 + oppLocationGF * 0.25 + oppTeam.l10GoalsForPerGame * 0.25
				const oppOffenseRatio = oppEffectiveGF / leagueAvgGF
				gaFactor = clamp(1 + (oppOffenseRatio - 1) * 0.6, 0.82, 1.2)
				shotsFactor = clamp(1 + (oppOffenseRatio - 1) * 0.35, 0.9, 1.12)

				const ownPtPct = ownTeam?.pointPctg ?? 0.5
				winBoost = clamp((ownPtPct - oppTeam.pointPctg) * 0.35 + (isHome ? 0.04 : -0.04), -0.15, 0.15)
			}

			// Small career-vs-opponent adjustment if >= 4 career appearances
			const oppCareerStats = prevStats ? mergeFranchiseStats(prevStats, opponentAbbrev, true) : null
			let careerGaNudge = 1
			if (oppCareerStats && oppCareerStats.gamesPlayed >= 4 && baseRate.goalsAgainst > 0.5) {
				const oppCareerGAA = oppCareerStats.goalsAgainst / oppCareerStats.gamesPlayed
				careerGaNudge = clamp(1 + (oppCareerGAA / baseRate.goalsAgainst - 1) * 0.12, 0.94, 1.06)
			}

			const gGA = baseRate.goalsAgainst * gaFactor * careerGaNudge
			const gSaves = baseRate.saves * shotsFactor
			const gWin = clamp(baseRate.wins + winBoost, 0.12, 0.82)
			const gOtLoss = clamp(baseRate.otLosses, 0.03, 0.22)
			const gLoss = Math.max(0, 1 - gWin - gOtLoss)
			const gShutout = clamp(baseRate.shutOuts / gaFactor, 0, 0.25)

			const perStartPoints = calculateGoalieFantasyPoints(
				{
					wins: gWin,
					otLosses: gOtLoss,
					goalsAgainst: gGA,
					saves: gSaves,
					shutOuts: gShutout,
				},
				scoring,
			)

			sumPerStartFP += perStartPoints
			expectedWeeklyPointTotal += perStartPoints * perGameStartFactor

			weekProjections.wins += gWin * perGameStartFactor
			weekProjections.losses += gLoss * perGameStartFactor
			weekProjections.otLosses += gOtLoss * perGameStartFactor
			weekProjections.shutOuts += gShutout * perGameStartFactor
			weekProjections.goalsAgainst += gGA * perGameStartFactor
			weekProjections.saves += gSaves * perGameStartFactor

			// For goalies, LOWER opponent GF/G + higher win boost = favorable matchup
			const baseStartFP = calculateGoalieFantasyPoints(baseRate, scoring)
			const matchupMultiplier =
				baseStartFP > 0.5 ? clamp(perStartPoints / baseStartFP, 0.75, 1.3) : clamp(1 / gaFactor, 0.8, 1.2)
			const matchupRating: 'Favorable' | 'Neutral' | 'Tough' =
				matchupMultiplier >= 1.06 ? 'Favorable' : matchupMultiplier <= 0.94 ? 'Tough' : 'Neutral'

			const matchupNote = oppTeam
				? `${opponentAbbrev} scores ${oppEffectiveGF.toFixed(2)} GF/G • ${isHome ? 'Home' : 'Away'}`
				: `${isHome ? 'Home' : 'Away'} matchup`

			gameProjections.push({
				gameId: String(game.id),
				opponentAbbrev,
				isHome,
				projectedPoints: RoundingService.roundToDecimal(perStartPoints, 2),
				matchupMultiplier: RoundingService.roundToDecimal(matchupMultiplier, 2),
				matchupRating,
				matchupNote,
			})
		}

		const totalProjectedShots = weekProjections.saves + weekProjections.goalsAgainst
		const savePctg = totalProjectedShots > 0 ? weekProjections.saves / totalProjectedShots : 0

		const seasonAvgPerGame = seasonGP > 0 ? calculateGoalieFantasyPoints(seasonRate, scoring) : 0

		const roundedProjections: GoalieSeasonTotals = {
			gamesPlayed: RoundingService.roundToDecimal(projectedStarts, 1),
			wins: RoundingService.roundToDecimal(weekProjections.wins, 2),
			losses: RoundingService.roundToDecimal(weekProjections.losses, 2),
			otLosses: RoundingService.roundToDecimal(weekProjections.otLosses, 2),
			shutOuts: RoundingService.roundToDecimal(weekProjections.shutOuts, 2),
			goalsAgainst: RoundingService.roundToDecimal(weekProjections.goalsAgainst, 2),
			saves: RoundingService.roundToDecimal(weekProjections.saves, 2),
			savePctg: RoundingService.roundToDecimal(savePctg, 3),
		}

		const projectionBreakdown: ProjectionBreakdown = {
			seasonAvgPerGame: RoundingService.roundToDecimal(seasonAvgPerGame, 2),
			recentAvgPerGame: RoundingService.roundToDecimal(rawRecentAvgFP, 2),
			projectedPerGame: RoundingService.roundToDecimal(
				games.length > 0 ? sumPerStartFP / games.length : 0,
				2,
			),
			teamGamesThisWeek: games.length,
			projectedStarts: RoundingService.roundToDecimal(projectedStarts, 1),
			startShare: Math.round(startShare * 100),
			weightsUsed: {
				season: Math.round(weights.season * 100),
				recent: Math.round(weights.recent * 100),
				career: Math.round(weights.career * 100),
			},
		}

		return {
			recentPerformance,
			expectedWeeklyPointTotal: RoundingService.roundToDecimal(expectedWeeklyPointTotal, 2),
			weekProjections: roundedProjections,
			gameProjections,
			projectionBreakdown,
		}
	}
}

export const PlayerStatCalcUtil = new PlayerStatCalculationUtilityPrototype()
