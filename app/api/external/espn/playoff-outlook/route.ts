import { NextResponse } from 'next/server'
import { fetchESPNLeagueAllRosters } from '@/app/lib/api/external/espn/espn.api'
import {
	ESPNCredentialsInput,
	ESPNPlayoffOutlookResponse,
	PlayoffRosterPlayerInsight,
	PlayoffScheduleGrade,
	TradeSignalType,
} from '@/app/lib/api/external/espn/espn.types'
import {
	fetchLeagueBulkSnapshot,
	matchAndBuildBulkPlayer,
} from '@/app/lib/api/external/nhl/nhl-league-bulk.api'
import { NHLTeamAPI } from '@/app/lib/api/external/nhl/nhl-teams.api'
import { DEFAULT_SCORING_SETTINGS, ScoringSettings } from '@/app/lib/config'
import { PlayerStatCalcUtil } from '@/app/utils/calculate-stats.util'
import { buildPlayoffRounds, fetchNHLPlayoffSchedules } from '@/app/utils/playoff-schedule.util'
import { RoundingService } from '@/app/utils/rounding-util'

async function handlePlayoffOutlookRequest(
	input: ESPNCredentialsInput & { scoring?: ScoringSettings },
) {
	const [espnData, bulkSnapshot, leagueTeamMetrics] = await Promise.all([
		fetchESPNLeagueAllRosters(input),
		fetchLeagueBulkSnapshot(),
		NHLTeamAPI.fetchLeagueTeamMetrics(),
	])

	const { rounds, weeks } = buildPlayoffRounds({
		scoringPeriodId: espnData.scoringPeriodId,
		finalScoringPeriod: espnData.finalScoringPeriod,
		matchupPeriodCount: espnData.matchupPeriodCount,
		playoffMatchupPeriodLength: espnData.playoffMatchupPeriodLength,
		playoffTeamCount: espnData.playoffTeamCount,
		matchupPeriods: espnData.matchupPeriods,
	})

	const { scheduleByTeamMap, allPlayoffGamesByTeam } = await fetchNHLPlayoffSchedules(weeks)

	const teamSchedules = Array.from(scheduleByTeamMap.values()).sort(
		(a, b) =>
			b.totalPlayoffGames - a.totalPlayoffGames ||
			(b.gamesByRound[rounds.length] ?? 0) - (a.gamesByRound[rounds.length] ?? 0) ||
			b.lightNightGames - a.lightNightGames ||
			a.teamAbbrev.localeCompare(b.teamAbbrev),
	)

	const activeScoring: ScoringSettings =
		input.scoring ?? espnData.leagueScoringFromESPN ?? DEFAULT_SCORING_SETTINGS

	const myRosterOutlook: PlayoffRosterPlayerInsight[] = []
	const tradeTargets: PlayoffRosterPlayerInsight[] = []

	for (const { summary: team, roster } of espnData.teamsWithRosters) {
		const isOnMyTeam = team.id === espnData.myTeamId
		const isOwnerOutOfPlayoffs = team.playoffSeed > espnData.playoffTeamCount
		const ownerRecord = team.record
			? `${team.record.wins}-${team.record.losses}-${team.record.ties}`
			: '—'

		for (const p of roster) {
			const isGoalie = p.defaultPosition === 'G'
			const isDefense = p.defaultPosition === 'D'
			const positionGroup: 'F' | 'D' | 'G' = isGoalie ? 'G' : isDefense ? 'D' : 'F'

			const bulkMatch = matchAndBuildBulkPlayer(
				bulkSnapshot,
				p.fullName,
				p.proTeamAbbrev,
				isGoalie,
				isDefense,
			)

			const teamAbbrev = bulkMatch?.teamAbbrev || p.proTeamAbbrev
			const teamSched = scheduleByTeamMap.get(teamAbbrev)
			const gamesByWeek = teamSched?.gamesByWeek ?? {}
			const gamesByRound = teamSched?.gamesByRound ?? {}
			const totalPlayoffGames = teamSched?.totalPlayoffGames ?? 0
			const playoffBackToBacks = teamSched?.backToBackCount ?? 0
			const scheduleGrade: PlayoffScheduleGrade = teamSched?.grade ?? 'C'

			let seasonAvgPerGame = 0
			let recentAvgPerGame: number | null = null
			let projectedPerGame = 0
			let playoffExpectedGames = totalPlayoffGames
			let projectedPlayoffPoints = 0
			let gamesPlayed = 0
			let shotsPerGame: number | null = null
			let shootingPct: number | null = null
			let shootingPctDelta: number | null = null
			let recentFormDelta: number | null = null

			if (bulkMatch) {
				const sampleGames = allPlayoffGamesByTeam.get(teamAbbrev) ?? []
				if (isGoalie) {
					const calc = PlayerStatCalcUtil.calculateGoalie(
						bulkMatch.playerProfile,
						sampleGames.slice(0, 4),
						{},
						bulkMatch.recentPerformance,
						{ leagueTeamMetrics, scoring: activeScoring },
					)
					const goalieRow = bulkSnapshot.goaliesById.get(bulkMatch.nhlPlayerId)
					gamesPlayed = goalieRow?.gamesPlayed ?? 0
					seasonAvgPerGame = calc.projectionBreakdown.seasonAvgPerGame
					recentAvgPerGame = calc.projectionBreakdown.recentAvgPerGame
					projectedPerGame = calc.projectionBreakdown.projectedPerGame

					const startShareDecimal = (calc.projectionBreakdown.startShare ?? 55) / 100
					const b2bAdjustedStarts = Math.max(
						0,
						Math.min(
							totalPlayoffGames - playoffBackToBacks * 0.65,
							totalPlayoffGames * startShareDecimal,
						),
					)
					playoffExpectedGames = RoundingService.roundToDecimal(b2bAdjustedStarts, 1)
					projectedPlayoffPoints = RoundingService.roundToDecimal(
						projectedPerGame * playoffExpectedGames,
						1,
					)
				} else {
					const calc = PlayerStatCalcUtil.calculateSkater(
						bulkMatch.playerProfile,
						sampleGames.slice(0, 4),
						{},
						bulkMatch.recentPerformance,
						{
							realtimeStats: bulkMatch.realtimeStats,
							leagueTeamMetrics,
							scoring: activeScoring,
						},
					)
					const skaterRow = bulkSnapshot.skatersById.get(bulkMatch.nhlPlayerId)
					gamesPlayed = skaterRow?.gamesPlayed ?? 0
					seasonAvgPerGame = calc.projectionBreakdown.seasonAvgPerGame
					recentAvgPerGame = calc.projectionBreakdown.recentAvgPerGame
					projectedPerGame = calc.projectionBreakdown.projectedPerGame
					playoffExpectedGames = totalPlayoffGames
					projectedPlayoffPoints = RoundingService.roundToDecimal(
						projectedPerGame * totalPlayoffGames,
						1,
					)

					if (skaterRow && skaterRow.gamesPlayed >= 8 && skaterRow.shots > 0) {
						shotsPerGame = RoundingService.roundToDecimal(
							skaterRow.shots / skaterRow.gamesPlayed,
							2,
						)
						const rawSPct = (skaterRow.goals / skaterRow.shots) * 100
						shootingPct = RoundingService.roundToDecimal(rawSPct, 1)
						const baseline = isDefense ? 5.5 : 10.8
						shootingPctDelta = RoundingService.roundToDecimal(rawSPct - baseline, 1)
					}
				}

				if (recentAvgPerGame !== null && seasonAvgPerGame > 0) {
					recentFormDelta = RoundingService.roundToDecimal(recentAvgPerGame - seasonAvgPerGame, 2)
				}
			}

			// Evaluate Buy-Low / Sell-High / Playoff Gem / Playoff Fade signals
			const signalReasons: string[] = []
			let signal: TradeSignalType = 'neutral'

			const isSnakebitShooter =
				!isGoalie &&
				gamesPlayed >= 10 &&
				shotsPerGame !== null &&
				shotsPerGame >= 2.0 &&
				shootingPctDelta !== null &&
				shootingPctDelta <= -2.8

			const isColdStud =
				projectedPerGame >= 2.2 && recentFormDelta !== null && recentFormDelta <= -0.65

			const isUnsustainablyHot =
				!isGoalie &&
				gamesPlayed >= 12 &&
				shootingPctDelta !== null &&
				shootingPctDelta >= 6.5

			const isHotRecent = recentFormDelta !== null && recentFormDelta >= 0.75

			if (scheduleGrade === 'A+' || scheduleGrade === 'A') {
				signalReasons.push(`${totalPlayoffGames} playoff GP (${scheduleGrade})`)
			} else if (scheduleGrade === 'D') {
				signalReasons.push(`Light ${totalPlayoffGames}-game playoff schedule (${scheduleGrade})`)
			}

			if (isSnakebitShooter && shootingPct !== null && shotsPerGame !== null) {
				signalReasons.push(`Cold ${shootingPct}% S% on ${shotsPerGame} SOG/G — bounce-back`)
			} else if (isColdStud && recentFormDelta !== null) {
				signalReasons.push(`Recent dip (${recentFormDelta.toFixed(2)} FP/G vs season)`)
			} else if (isUnsustainablyHot && shootingPct !== null) {
				signalReasons.push(`Hot ${shootingPct}% S% — regression risk`)
			}

			if (isGoalie && playoffBackToBacks >= 3) {
				signalReasons.push(`${playoffBackToBacks} playoff B2B sets`)
			}

			if (!isOnMyTeam && isOwnerOutOfPlayoffs) {
				signalReasons.push(`Owner in #${team.playoffSeed} (Seller)`)
			}

			if (typeof p.keeperValue === 'number' && p.keeperValue > 0 && p.keeperValue <= 12) {
				signalReasons.push(`Bargain $${p.keeperValue} keeper`)
			}

			if (isSnakebitShooter || (isColdStud && scheduleGrade !== 'D')) {
				signal = 'buy-low'
			} else if (isUnsustainablyHot || ((scheduleGrade === 'D' || scheduleGrade === 'C') && isHotRecent)) {
				signal = 'sell-high'
			} else if (
				(scheduleGrade === 'A+' || scheduleGrade === 'A') &&
				projectedPerGame >= (isGoalie ? 3.0 : 2.1)
			) {
				signal = 'playoff-gem'
			} else if (scheduleGrade === 'D' || (isGoalie && playoffBackToBacks >= 3 && scheduleGrade === 'C')) {
				signal = 'playoff-fade'
			}

			// Composite Trade Target Score for ranking other teams' assets
			let tradeTargetScore = projectedPlayoffPoints
			if (signal === 'buy-low') tradeTargetScore += 8
			if (scheduleGrade === 'A+') tradeTargetScore += 6
			else if (scheduleGrade === 'A') tradeTargetScore += 3.5
			else if (scheduleGrade === 'D') tradeTargetScore -= 6
			if (!isOnMyTeam && isOwnerOutOfPlayoffs) tradeTargetScore += 5
			if (typeof p.keeperValue === 'number' && p.keeperValue > 0 && p.keeperValue <= 12) {
				tradeTargetScore += 3.5
			}
			if (signal === 'sell-high') tradeTargetScore -= 4

			const insight: PlayoffRosterPlayerInsight = {
				espnPlayerId: p.espnPlayerId,
				nhlPlayerId: bulkMatch?.nhlPlayerId ?? null,
				fullName: p.fullName,
				teamAbbrev,
				teamLogo: `https://assets.nhle.com/logos/nhl/svg/${teamAbbrev}_light.svg`,
				headshot: bulkMatch?.playerProfile.headshot ?? null,
				defaultPosition: p.defaultPosition,
				positionGroup,
				slotLabel: p.slotLabel,
				injuryStatus: p.injuryStatus,
				keeperValue: p.keeperValue,
				ownerTeamId: team.id,
				ownerTeamName: team.name,
				ownerTeamAbbrev: team.abbrev,
				ownerPlayoffSeed: team.playoffSeed,
				ownerRecord,
				isOnMyTeam,
				isOwnerOutOfPlayoffs,
				gamesByWeek,
				gamesByRound,
				totalPlayoffGames,
				playoffExpectedGames,
				playoffBackToBacks,
				scheduleGrade,
				seasonAvgPerGame,
				recentAvgPerGame,
				projectedPerGame,
				projectedPlayoffPoints,
				gamesPlayed,
				shotsPerGame,
				shootingPct,
				shootingPctDelta,
				recentFormDelta,
				signal,
				signalReasons: signalReasons.slice(0, 3),
				tradeTargetScore: RoundingService.roundToDecimal(tradeTargetScore, 1),
			}

			if (isOnMyTeam) {
				myRosterOutlook.push(insight)
			} else if (bulkMatch) {
				tradeTargets.push(insight)
			}
		}
	}

	myRosterOutlook.sort(
		(a, b) => b.projectedPlayoffPoints - a.projectedPlayoffPoints || b.totalPlayoffGames - a.totalPlayoffGames,
	)
	tradeTargets.sort(
		(a, b) => b.tradeTargetScore - a.tradeTargetScore || b.projectedPlayoffPoints - a.projectedPlayoffPoints,
	)

	const myTeamSummary = espnData.teamsWithRosters.find((t) => t.summary.id === espnData.myTeamId)?.summary

	const payload: ESPNPlayoffOutlookResponse = {
		leagueId: espnData.leagueId,
		leagueName: espnData.leagueName,
		season: espnData.season,
		playoffTeamCount: espnData.playoffTeamCount,
		myTeamId: espnData.myTeamId,
		myTeamName: myTeamSummary?.name ?? 'My Team',
		rounds,
		weeks,
		teamSchedules,
		myRosterOutlook,
		tradeTargets,
	}

	return NextResponse.json(payload)
}

export async function GET(request: Request) {
	try {
		if (!process.env.ESPN_LEAGUE_ID) {
			return NextResponse.json(
				{ error: 'Connect your ESPN league first to view playoff outlook and trade targets.' },
				{ status: 400 },
			)
		}
		const { searchParams } = new URL(request.url)
		const teamIdParam = searchParams.get('teamId')
		const teamId = teamIdParam ? Number(teamIdParam) : undefined
		return await handlePlayoffOutlookRequest({
			teamId: teamId && !Number.isNaN(teamId) ? teamId : undefined,
		})
	} catch (error) {
		console.error('Error in GET /api/external/espn/playoff-outlook:', error)
		return NextResponse.json(
			{ error: error instanceof Error ? error.message : 'Failed to fetch playoff outlook' },
			{ status: 500 },
		)
	}
}

export async function POST(request: Request) {
	try {
		const body = (await request.json()) as ESPNCredentialsInput & { scoring?: ScoringSettings }
		return await handlePlayoffOutlookRequest(body)
	} catch (error) {
		console.error('Error in POST /api/external/espn/playoff-outlook:', error)
		return NextResponse.json(
			{ error: error instanceof Error ? error.message : 'Failed to fetch playoff outlook' },
			{ status: 500 },
		)
	}
}
