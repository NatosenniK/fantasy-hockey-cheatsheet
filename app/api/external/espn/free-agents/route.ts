import { NextResponse } from 'next/server'
import { fetchESPNFreeAgents } from '@/app/lib/api/external/espn/espn.api'
import {
	ESPNCredentialsInput,
	ESPNFreeAgentsResponse,
	PlayoffScheduleGrade,
	ProjectedFreeAgent,
	TradeSignalType,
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
import { buildPlayoffRounds, fetchNHLPlayoffSchedules } from '@/app/utils/playoff-schedule.util'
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

	const { rounds: playoffRounds, weeks: playoffWeeks } = buildPlayoffRounds(espnData.scheduleMeta)
	const { scheduleByTeamMap } = await fetchNHLPlayoffSchedules(playoffWeeks)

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

		// Playoff schedule data for this FA's NHL club
		const teamSched = scheduleByTeamMap.get(teamAbbrev) ?? scheduleByTeamMap.get(fa.proTeamAbbrev)
		const playoffGamesTotal = teamSched?.totalPlayoffGames ?? 0
		const playoffGamesByRound = teamSched?.gamesByRound ?? {}
		const playoffBackToBacks = teamSched?.backToBackCount ?? 0
		const playoffScheduleGrade: PlayoffScheduleGrade = teamSched?.grade ?? 'C'

		const projPerGame = calc.projectionBreakdown.projectedPerGame
		let projectedPlayoffPoints = 0
		let gamesPlayed = 0
		let shotsPerGame: number | null = null
		let shootingPct: number | null = null
		let shootingPctDelta: number | null = null

		if (isGoalie) {
			const goalieRow = bulkSnapshot.goaliesById.get(nhlPlayerId)
			gamesPlayed = goalieRow?.gamesPlayed ?? 0
			const startShareDecimal = (calc.projectionBreakdown.startShare ?? 45) / 100
			const expectedPlayoffStarts = Math.max(
				0,
				Math.min(playoffGamesTotal - playoffBackToBacks * 0.65, playoffGamesTotal * startShareDecimal),
			)
			projectedPlayoffPoints = RoundingService.roundToDecimal(projPerGame * expectedPlayoffStarts, 1)
		} else {
			const skaterRow = bulkSnapshot.skatersById.get(nhlPlayerId)
			gamesPlayed = skaterRow?.gamesPlayed ?? 0
			projectedPlayoffPoints = RoundingService.roundToDecimal(projPerGame * playoffGamesTotal, 1)

			if (skaterRow && skaterRow.gamesPlayed >= 8 && skaterRow.shots > 0) {
				shotsPerGame = RoundingService.roundToDecimal(skaterRow.shots / skaterRow.gamesPlayed, 2)
				const rawSPct = (skaterRow.goals / skaterRow.shots) * 100
				shootingPct = RoundingService.roundToDecimal(rawSPct, 1)
				const baseline = isDefense ? 5.5 : 10.8
				shootingPctDelta = RoundingService.roundToDecimal(rawSPct - baseline, 1)
			}
		}

		const toiTrendPct = calc.projectionBreakdown.toiTrendPct ?? 0

		const isSnakebitShooter =
			!isGoalie &&
			gamesPlayed >= 10 &&
			shotsPerGame !== null &&
			shotsPerGame >= 1.8 &&
			shootingPctDelta !== null &&
			shootingPctDelta <= -2.8

		const isRisingUsageBuyLow =
			!isGoalie &&
			gamesPlayed >= 8 &&
			toiTrendPct >= 5 &&
			shootingPctDelta !== null &&
			shootingPctDelta <= -1.5

		const isColdDipProducer = projPerGame >= 1.8 && hotFormDelta <= -0.55

		const isUnsustainablyHot =
			!isGoalie && gamesPlayed >= 12 && shootingPctDelta !== null && shootingPctDelta >= 7.0

		const signalReasons: string[] = []
		let signal: TradeSignalType = 'neutral'

		if (playoffScheduleGrade === 'A+' || playoffScheduleGrade === 'A') {
			signalReasons.push(`${playoffGamesTotal} playoff GP (${playoffScheduleGrade})`)
		} else if (playoffScheduleGrade === 'D') {
			signalReasons.push(`Light ${playoffGamesTotal}-GP playoff sched (${playoffScheduleGrade})`)
		}

		if (isSnakebitShooter && shootingPct !== null && shotsPerGame !== null) {
			signalReasons.push(`Cold ${shootingPct}% S% on ${shotsPerGame} SOG/G — bounce-back`)
		} else if (isRisingUsageBuyLow && shootingPct !== null) {
			signalReasons.push(`TOI +${toiTrendPct}% with cold ${shootingPct}% S%`)
		} else if (isColdDipProducer) {
			signalReasons.push(`Recent dip (${hotFormDelta.toFixed(2)} FP/G vs season)`)
		} else if (isUnsustainablyHot && shootingPct !== null) {
			signalReasons.push(`Hot ${shootingPct}% S% — regression risk`)
		}

		if (!isGoalie && toiTrendPct >= 6 && !isRisingUsageBuyLow) {
			signalReasons.push(`Ice time surging (+${toiTrendPct}% TOI)`)
		}

		if (isSnakebitShooter || isRisingUsageBuyLow || (isColdDipProducer && playoffScheduleGrade !== 'D')) {
			signal = 'buy-low'
		} else if (isUnsustainablyHot) {
			signal = 'sell-high'
		} else if (
			(playoffScheduleGrade === 'A+' || playoffScheduleGrade === 'A') &&
			projPerGame >= (isGoalie ? 2.5 : 1.75)
		) {
			signal = 'playoff-gem'
		} else if (playoffScheduleGrade === 'D') {
			signal = 'playoff-fade'
		}

		// Buy-low stash score combines talent, shooting/form rebound, rising usage, and playoff schedule
		let buyLowScore = projPerGame * 10
		if (signal === 'buy-low') buyLowScore += 12
		if (shootingPctDelta !== null && shootingPctDelta < 0 && (shotsPerGame ?? 0) >= 1.6) {
			buyLowScore += Math.min(8, Math.abs(shootingPctDelta))
		}
		if (playoffScheduleGrade === 'A+') buyLowScore += 6
		else if (playoffScheduleGrade === 'A') buyLowScore += 4
		else if (playoffScheduleGrade === 'D') buyLowScore -= 5
		if (toiTrendPct >= 5) buyLowScore += 3.5
		if (signal === 'sell-high') buyLowScore -= 6
		if (ruledOut) buyLowScore -= 15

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
			gamesPlayed,
			shotsPerGame,
			shootingPct,
			shootingPctDelta,
			playoffGamesTotal,
			playoffGamesByRound,
			playoffBackToBacks,
			playoffScheduleGrade,
			projectedPlayoffPoints,
			signal,
			signalReasons: signalReasons.slice(0, 3),
			buyLowScore: RoundingService.roundToDecimal(buyLowScore, 1),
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
		playoffRounds,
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
