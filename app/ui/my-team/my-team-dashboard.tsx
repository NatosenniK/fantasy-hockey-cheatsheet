'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
	faArrowsRotate,
	faCheck,
	faExclamationTriangle,
	faGear,
	faLightbulb,
	faChevronDown,
	faChevronUp,
	faSliders,
	faTrophy,
	faUserPlus,
} from '@fortawesome/free-solid-svg-icons'
import {
	ESPNCredentialsInput,
	ESPNMyTeamResponse,
	ESPNTeamSummary,
	ProjectedRosterPlayer,
	ProjectedTeamData,
	isESPNPlayerRuledOut,
} from '@/app/lib/api/external/espn/espn.types'
import { ScoringSettings } from '@/app/lib/config'
import { LeagueTeamMetrics } from '@/app/lib/api/external/nhl/nhl-teams.types'
import { PlayerStatCalcUtil } from '@/app/utils/calculate-stats.util'
import { RoundingService } from '@/app/utils/rounding-util'
import { DateService } from '@/app/utils/date.util'
import { useScoring } from '@/app/context/scoring-context'
import { PlayerHeadshot } from '../visuals/headshot'
import NHLTeamLogo from '../visuals/team-logo'
import { ESPNConnectModal, ESPNConnectionForm, ESPN_STORAGE_KEY, StoredESPNConfig } from './espn-connect-modal'
import FreeAgentsPanel from './free-agents-panel'
import { IceEdgeCrest } from '../visuals/site-logo'

function readStoredESPNConfig(): StoredESPNConfig {
	if (typeof window === 'undefined') return { leagueId: '', swid: '', espnS2: '' }
	try {
		const raw = window.localStorage.getItem(ESPN_STORAGE_KEY)
		if (!raw) return { leagueId: '', swid: '', espnS2: '' }
		const parsed = JSON.parse(raw)
		return {
			leagueId: parsed.leagueId || '',
			swid: parsed.swid || '',
			espnS2: parsed.espnS2 || '',
		}
	} catch {
		return { leagueId: '', swid: '', espnS2: '' }
	}
}

function recalculateTeam(
	teamData: ProjectedTeamData,
	leagueTeamMetrics: LeagueTeamMetrics,
	scoring: ScoringSettings,
	goalieStartsOverrides: Record<number, number | null>,
): ProjectedTeamData {
	let starterProjectedTotal = 0
	let starterRemainingProjected = 0
	let benchProjectedTotal = 0
	let starterExpectedGames = 0
	let starterRemainingExpectedGames = 0
	let starterSkaterGames = 0
	let starterGoalieStarts = 0

	const updatedRoster: ProjectedRosterPlayer[] = teamData.roster.map((p) => {
		if (!p.matched || !p.playerProfile) return p

		const isGoalie = p.playerProfile.position === 'G'
		const ruledOut = isESPNPlayerRuledOut(p.espn)
		const override = goalieStartsOverrides[p.espn.espnPlayerId]

		const fullCalc = isGoalie
			? PlayerStatCalcUtil.calculateGoalie(p.playerProfile, p.games, {}, p.recentPerformance, {
					leagueTeamMetrics,
					scoring,
					startsOverride: override,
				})
			: PlayerStatCalcUtil.calculateSkater(p.playerProfile, p.games, {}, p.recentPerformance, {
					realtimeStats: p.realtimeStats,
					leagueTeamMetrics,
					scoring,
				})

		const remCalc =
			p.remainingGames.length === p.games.length
				? fullCalc
				: isGoalie
					? PlayerStatCalcUtil.calculateGoalie(p.playerProfile, p.remainingGames, {}, p.recentPerformance, {
							leagueTeamMetrics,
							scoring,
							startsOverride: override,
						})
					: PlayerStatCalcUtil.calculateSkater(p.playerProfile, p.remainingGames, {}, p.recentPerformance, {
							realtimeStats: p.realtimeStats,
							leagueTeamMetrics,
							scoring,
						})

		const expectedWeekly = ruledOut ? 0 : fullCalc.expectedWeeklyPointTotal
		const remainingWeekly = ruledOut ? 0 : remCalc.expectedWeeklyPointTotal
		const completedGamesProjected = RoundingService.roundToDecimal(
			Math.max(0, expectedWeekly - remainingWeekly),
			2,
		)
		const liveUpdatedProjection = RoundingService.roundToDecimal(p.actualWeekPoints + remainingWeekly, 2)
		const shouldShowPace =
			!ruledOut &&
			(p.espn.isStarter || p.actualWeekPoints !== 0) &&
			(isGoalie
				? p.actualWeekPoints !== 0 || p.completedGamesCount >= 2
				: p.completedGamesCount > 0 || p.actualWeekPoints !== 0)
		const paceDelta = shouldShowPace
			? RoundingService.roundToDecimal(p.actualWeekPoints - completedGamesProjected, 2)
			: null

		const completedIds = new Set(p.gameProjections.filter((gp) => gp.isCompleted).map((gp) => gp.gameId))

		if (p.espn.isStarter) {
			starterProjectedTotal += expectedWeekly
			starterRemainingProjected += remainingWeekly
			if (!ruledOut) {
				const fullGP = isGoalie
					? (fullCalc.projectionBreakdown.projectedStarts ?? p.games.length)
					: p.games.length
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
			benchProjectedTotal += expectedWeekly
		}

		return {
			...p,
			completedGamesProjected,
			expectedWeeklyPointTotal: expectedWeekly,
			remainingWeeklyPointTotal: remainingWeekly,
			liveUpdatedProjection,
			paceDelta,
			gameProjections: fullCalc.gameProjections.map((gp) => ({
				...gp,
				projectedPoints: ruledOut ? 0 : gp.projectedPoints,
				isCompleted: completedIds.has(gp.gameId),
			})),
			remainingGameProjections: remCalc.gameProjections.map((gp) => ({
				...gp,
				projectedPoints: ruledOut ? 0 : gp.projectedPoints,
				isCompleted: false,
			})),
			projectionBreakdown:
				ruledOut && isGoalie
					? { ...fullCalc.projectionBreakdown, projectedStarts: 0 }
					: fullCalc.projectionBreakdown,
		}
	})

	const roundedStarterProj = RoundingService.roundToDecimal(starterProjectedTotal, 2)
	const roundedStarterRem = RoundingService.roundToDecimal(starterRemainingProjected, 2)
	const projectedFinalScore = RoundingService.roundToDecimal(teamData.liveScore + roundedStarterRem, 2)
	const teamPaceDelta = RoundingService.roundToDecimal(projectedFinalScore - roundedStarterProj, 2)

	return {
		...teamData,
		starterProjectedTotal: roundedStarterProj,
		starterRemainingProjected: roundedStarterRem,
		projectedFinalScore,
		teamPaceDelta,
		benchProjectedTotal: RoundingService.roundToDecimal(benchProjectedTotal, 2),
		starterExpectedGames: RoundingService.roundToDecimal(starterExpectedGames, 1),
		starterRemainingExpectedGames: RoundingService.roundToDecimal(starterRemainingExpectedGames, 1),
		starterSkaterGames: RoundingService.roundToDecimal(starterSkaterGames, 1),
		starterGoalieStarts: RoundingService.roundToDecimal(starterGoalieStarts, 1),
		roster: updatedRoster,
	}
}

interface StartSitSuggestion {
	type: 'injury' | 'upgrade'
	message: string
}

function buildStartSitSuggestions(roster: ProjectedRosterPlayer[]): StartSitSuggestion[] {
	const suggestions: StartSitSuggestion[] = []
	const starters = roster.filter((p) => p.espn.isStarter)
	const healthyBench = roster.filter(
		(p) => p.espn.isBench && p.matched && p.espn.injuryStatus === 'ACTIVE' && p.expectedWeeklyPointTotal > 0,
	)

	for (const s of starters) {
		if (s.espn.injuryStatus && s.espn.injuryStatus !== 'ACTIVE') {
			const statusLabel = s.espn.injuryStatus.replace(/_/g, ' ')
			suggestions.push({
				type: 'injury',
				message: `${s.espn.fullName} (${s.espn.slotLabel}) is currently listed as ${statusLabel} in an active slot.`,
			})
		}
	}

	const usedStarters = new Set<number>()
	const sortedBench = [...healthyBench].sort((a, b) => b.expectedWeeklyPointTotal - a.expectedWeeklyPointTotal)

	for (const benchPlayer of sortedBench) {
		const eligibleStarterSlots = new Set(
			benchPlayer.espn.eligibleSlotIds.filter((id) => id !== 7 && id !== 8 && id !== 9),
		)
		const candidates = starters
			.filter(
				(s) =>
					!usedStarters.has(s.espn.espnPlayerId) &&
					eligibleStarterSlots.has(s.espn.lineupSlotId) &&
					benchPlayer.expectedWeeklyPointTotal >= s.expectedWeeklyPointTotal + 1.25,
			)
			.sort((a, b) => a.expectedWeeklyPointTotal - b.expectedWeeklyPointTotal)

		if (candidates.length > 0) {
			const weakestStarter = candidates[0]
			usedStarters.add(weakestStarter.espn.espnPlayerId)
			const diff = benchPlayer.expectedWeeklyPointTotal - weakestStarter.expectedWeeklyPointTotal
			suggestions.push({
				type: 'upgrade',
				message: `Consider starting ${benchPlayer.espn.fullName} (${benchPlayer.expectedWeeklyPointTotal.toFixed(1)} FP in ${benchPlayer.games.length} GP) over ${weakestStarter.espn.fullName} (${weakestStarter.expectedWeeklyPointTotal.toFixed(1)} FP in ${weakestStarter.games.length} GP) for +${diff.toFixed(1)} projected FP.`,
			})
		}
	}

	return suggestions.slice(0, 5)
}

function InjuryBadge({ status }: { status: string }) {
	if (!status || status === 'ACTIVE') return null
	const shortLabel =
		status === 'DAY_TO_DAY'
			? 'DTD'
			: status === 'INJURY_RESERVE'
				? 'IR'
				: status === 'OUT'
					? 'OUT'
					: status.slice(0, 4)

	const colorClass =
		status === 'DAY_TO_DAY'
			? 'bg-amber-500/20 text-amber-300 border-amber-400/30'
			: 'bg-rose-500/20 text-rose-300 border-rose-400/30'

	return (
		<span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${colorClass} uppercase`}>
			{shortLabel}
		</span>
	)
}

function PaceBadge({ delta }: { delta: number | null }) {
	if (delta === null) return null

	if (delta >= 0.75) {
		return (
			<span
				className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
				title={`Exceeding projected pace by +${delta.toFixed(1)} FP`}
			>
				+{delta.toFixed(1)} ▲
			</span>
		)
	}

	if (delta <= -0.75) {
		return (
			<span
				className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-400/30"
				title={`Behind projected pace by ${delta.toFixed(1)} FP`}
			>
				{delta.toFixed(1)} ▼
			</span>
		)
	}

	return (
		<span
			className="inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white/[0.06] text-slate-300 border border-white/10"
			title={`On pace (${delta >= 0 ? '+' : ''}${delta.toFixed(1)} FP vs expected)`}
		>
			On Pace
		</span>
	)
}

function RosterTableSection({
	title,
	players,
	subtotal,
	scoredSubtotal,
	hasMatchupStarted,
	goalieStartsOverrides,
	onGoalieStartsChange,
}: {
	title: string
	players: ProjectedRosterPlayer[]
	subtotal?: number
	scoredSubtotal?: number
	hasMatchupStarted: boolean
	goalieStartsOverrides: Record<number, number | null>
	onGoalieStartsChange: (espnPlayerId: number, starts: number | null) => void
}) {
	const [expandedId, setExpandedId] = useState<number | null>(null)

	if (players.length === 0) return null

	return (
		<div className="mb-7">
			<div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 px-1">
				<h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">{title}</h3>
				{subtotal !== undefined && (
					<div className="flex items-center gap-2">
						{hasMatchupStarted && scoredSubtotal !== undefined && (
							<div className="glass-pill rounded-full px-3 py-1 text-xs text-slate-300">
								Scored: <span className="font-bold text-white ml-1">{scoredSubtotal.toFixed(1)}</span>
							</div>
						)}
						<div className="glass-pill rounded-full px-3 py-1 text-xs text-slate-300">
							{hasMatchupStarted ? 'Proj Final:' : 'Week Proj:'}{' '}
							<span className="font-bold text-sky-300 ml-1">{subtotal.toFixed(1)} FP</span>
						</div>
					</div>
				)}
			</div>

			<div className="glass-panel rounded-2xl overflow-hidden">
				<div className="overflow-x-auto">
					<table className="min-w-full divide-y divide-white/10 text-sm">
						<thead className="bg-white/[0.04] text-slate-400 text-[11px] uppercase tracking-wider">
							<tr>
								<th className="px-3.5 py-3 text-left w-14">Slot</th>
								<th className="px-3.5 py-3 text-left">Player</th>
								<th className="px-3.5 py-3 text-left">Week Schedule</th>
								<th className="px-3.5 py-3 text-right hidden md:table-cell">Season</th>
								<th className="px-3.5 py-3 text-right hidden lg:table-cell">Proj / G</th>
								{hasMatchupStarted && (
									<th className="px-3.5 py-3 text-right">Scored / Pace</th>
								)}
								<th className="px-3.5 py-3 text-right">
									{hasMatchupStarted ? 'Live Proj' : 'Week Proj'}
								</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-white/[0.07]">
							{players.map((p) => {
								const isExpanded = expandedId === p.espn.espnPlayerId
								const isGoalie = p.playerProfile?.position === 'G' || p.espn.defaultPosition === 'G'
								const breakdown = p.projectionBreakdown
								const override = goalieStartsOverrides[p.espn.espnPlayerId]
								const ruledOut = isESPNPlayerRuledOut(p.espn)
								const denom = Math.max(p.expectedWeeklyPointTotal, p.actualWeekPoints, 0.1)
								const progressPct =
									hasMatchupStarted && p.actualWeekPoints > 0
										? Math.min(100, Math.max(4, Math.round((p.actualWeekPoints / denom) * 100)))
										: 0
								const progressColor =
									p.paceDelta !== null && p.paceDelta >= 0.75
										? 'bg-emerald-400'
										: p.paceDelta !== null && p.paceDelta <= -0.75
											? 'bg-rose-400'
											: 'bg-sky-400'
								const showOrigSubtext =
									hasMatchupStarted &&
									!ruledOut &&
									p.paceDelta !== null &&
									Math.abs(p.liveUpdatedProjection - p.expectedWeeklyPointTotal) >= 0.1

								return (
									<Fragment key={p.espn.espnPlayerId}>
										<tr
											onClick={() => setExpandedId(isExpanded ? null : p.espn.espnPlayerId)}
											className={`cursor-pointer transition-colors ${
												isExpanded ? 'bg-sky-500/10' : 'hover:bg-white/[0.05]'
											}`}
										>
											<td className="px-3.5 py-3 font-semibold text-slate-300">
												<span className="glass-pill inline-block min-w-10 text-center px-2 py-0.5 rounded-full text-xs text-slate-200">
													{p.espn.slotLabel}
												</span>
											</td>
											<td className="px-3.5 py-3">
												<div className="flex items-center gap-3">
													{p.playerProfile?.headshot ? (
														<PlayerHeadshot
															width={38}
															height={38}
															imageUrl={p.playerProfile.headshot}
															className="shrink-0 ring-1 ring-white/15 bg-slate-900/80"
														/>
													) : (
														<div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-xs text-slate-300 shrink-0">
															{p.espn.defaultPosition}
														</div>
													)}
													<div className="min-w-0">
														<div className="flex items-center gap-1.5 flex-wrap">
															<span className="font-semibold text-white truncate">
																{p.espn.fullName}
															</span>
															<InjuryBadge status={p.espn.injuryStatus} />
														</div>
														<div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
															{p.playerProfile?.teamLogo && (
																<NHLTeamLogo
																	imageUrl={p.playerProfile.teamLogo}
																	width={16}
																	height={16}
																	alt={p.espn.proTeamAbbrev}
																/>
															)}
															<span>
																{p.playerProfile?.currentTeamAbbrev ||
																	p.espn.proTeamAbbrev}
															</span>
															<span>•</span>
															<span>{p.espn.defaultPosition}</span>
															{p.espn.keeperValue ? (
																<>
																	<span>•</span>
																	<span className="text-slate-400">
																		${p.espn.keeperValue}
																	</span>
																</>
															) : null}
														</div>
													</div>
												</div>
											</td>
											<td className="px-3.5 py-3">
												{p.gameProjections.length === 0 ? (
													<span className="text-xs text-slate-400">
														{p.matched ? '0 games this week' : '0 NHL GP this season'}
													</span>
												) : (
													<div className="flex flex-wrap items-center gap-1.5">
														{p.gameProjections.map((gp) => (
															<span
																key={gp.gameId}
																className={`text-[11px] px-2 py-0.5 rounded-full font-medium border ${
																	gp.isCompleted
																		? 'bg-white/[0.03] text-slate-500 border-white/[0.06] line-through'
																		: gp.matchupRating === 'Favorable'
																			? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
																			: gp.matchupRating === 'Tough'
																				? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
																				: 'bg-white/[0.06] text-slate-300 border-white/10'
																}`}
																title={`${gp.isCompleted ? 'Completed • ' : ''}${gp.matchupNote} • ${gp.projectedPoints.toFixed(2)} FP`}
															>
																{gp.isCompleted ? '✓ ' : ''}
																{gp.isHome ? 'vs' : '@'} {gp.opponentAbbrev}
															</span>
														))}
													</div>
												)}
											</td>
											<td className="px-3.5 py-3 text-right text-slate-200 hidden md:table-cell">
												{breakdown ? breakdown.seasonAvgPerGame.toFixed(2) : '—'}
											</td>
											<td className="px-3.5 py-3 text-right text-slate-200 hidden lg:table-cell">
												{breakdown ? breakdown.projectedPerGame.toFixed(2) : '—'}
											</td>
											{hasMatchupStarted && (
												<td className="px-3.5 py-3 text-right">
													<div className="flex flex-col items-end gap-0.5">
														<span
															className={`text-sm font-bold ${
																p.actualWeekPoints > 0
																	? 'text-white'
																	: p.actualWeekPoints < 0
																		? 'text-rose-300'
																		: 'text-slate-500'
															}`}
														>
															{p.actualWeekPoints.toFixed(1)}
														</span>
														<PaceBadge delta={p.paceDelta} />
													</div>
												</td>
											)}
											<td className="px-3.5 py-3 text-right">
												<div className="flex items-center justify-end gap-2.5">
													<div className="min-w-[68px]">
														<div
															className={`text-base font-bold ${
																ruledOut ? 'text-slate-500' : 'text-sky-300'
															}`}
														>
															{(hasMatchupStarted
																? p.liveUpdatedProjection
																: p.expectedWeeklyPointTotal
															).toFixed(2)}
														</div>
														{ruledOut ? (
															<div className="text-[11px] text-rose-300/80">Ruled out</div>
														) : showOrigSubtext ? (
															<div className="text-[10px] text-slate-400">
																orig {p.expectedWeeklyPointTotal.toFixed(1)}
															</div>
														) : (
															isGoalie &&
															breakdown && (
																<div className="text-[11px] text-slate-400">
																	{breakdown.projectedStarts} / {p.games.length} starts
																</div>
															)
														)}
														{hasMatchupStarted && !ruledOut && p.expectedWeeklyPointTotal > 0 && (
															<div className="w-16 ml-auto h-1 bg-white/10 rounded-full overflow-hidden mt-1">
																<div
																	className={`h-full rounded-full ${progressColor}`}
																	style={{ width: `${progressPct}%` }}
																/>
															</div>
														)}
													</div>
													<FontAwesomeIcon
														icon={isExpanded ? faChevronUp : faChevronDown}
														className="h-3 w-3 text-slate-400"
													/>
												</div>
											</td>
										</tr>
										{isExpanded && (
											<tr className="bg-slate-950/45">
												<td colSpan={hasMatchupStarted ? 7 : 6} className="px-4 py-4">
													<div className="flex flex-col gap-3">
														{hasMatchupStarted && p.paceDelta !== null && (
															<div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 bg-white/[0.04] border border-white/10 rounded-xl px-3 py-2">
																<span>
																	Actual:{' '}
																	<strong className="text-white">
																		{p.actualWeekPoints.toFixed(1)} FP
																	</strong>{' '}
																	({p.completedGamesCount} completed GP)
																</span>
																<span className="text-slate-500">•</span>
																<span>
																	Expected so far:{' '}
																	<strong className="text-white">
																		{p.completedGamesProjected.toFixed(1)} FP
																	</strong>
																</span>
																<span className="text-slate-500">•</span>
																<span>
																	Remaining:{' '}
																	<strong className="text-sky-300">
																		+{p.remainingWeeklyPointTotal.toFixed(1)} FP
																	</strong>{' '}
																	({p.remainingGames.length} GP left)
																</span>
																<PaceBadge delta={p.paceDelta} />
															</div>
														)}

														{isGoalie && p.games.length > 0 && (
															<div
																className="flex flex-wrap items-center gap-1.5 text-xs"
																onClick={(e) => e.stopPropagation()}
															>
																<span className="text-slate-300 mr-1">
																	Expected Goalie Starts ({breakdown?.startShare ?? 0}
																	% season share):
																</span>
																<button
																	type="button"
																	onClick={() =>
																		onGoalieStartsChange(p.espn.espnPlayerId, null)
																	}
																	className={`px-2.5 py-1 rounded-full transition-all ${
																		override == null
																			? 'glass-button-primary text-white font-medium'
																			: 'glass-button text-slate-300'
																	}`}
																>
																	Auto
																</button>
																{Array.from(
																	{ length: p.games.length + 1 },
																	(_, i) => i,
																).map((s) => (
																	<button
																		key={s}
																		type="button"
																		onClick={() =>
																			onGoalieStartsChange(p.espn.espnPlayerId, s)
																		}
																		className={`px-2.5 py-1 rounded-full transition-all ${
																			override === s
																				? 'glass-button-primary text-white font-medium'
																				: 'glass-button text-slate-300'
																		}`}
																	>
																		{s}
																	</button>
																))}
															</div>
														)}

														{breakdown && !isGoalie && breakdown.hasRealtimePeripherals && (
															<div className="text-xs text-slate-300">
																Peripherals: {breakdown.hitsPerGame?.toFixed(1)} HIT/G •{' '}
																{breakdown.blocksPerGame?.toFixed(1)} BLK/G
																{breakdown.toiTrendPct
																	? ` • Recent TOI ${breakdown.toiTrendPct > 0 ? '+' : ''}${breakdown.toiTrendPct}%`
																	: ''}
															</div>
														)}

														{p.gameProjections.length > 0 ? (
															<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
																{p.games.map((g) => {
																	const gp = p.gameProjections.find(
																		(x) => x.gameId === String(g.id),
																	)
																	if (!gp) return null
																	return (
																		<div
																			key={g.id}
																			className={`glass-card rounded-xl p-3 text-xs flex justify-between items-center ${
																				gp.isCompleted ? 'opacity-65' : ''
																			}`}
																		>
																			<div>
																				<div className="font-semibold text-white flex items-center gap-1.5">
																					<span>
																						{gp.isHome ? 'vs' : '@'}{' '}
																						{gp.opponentAbbrev}
																					</span>
																					{gp.isCompleted && (
																						<span className="text-[10px] uppercase px-1.5 py-0.5 rounded-full bg-white/10 text-slate-300">
																							Final
																						</span>
																					)}
																				</div>
																				<div className="text-slate-400 mt-0.5">
																					{DateService.convertToReadableDateFromUTC(
																						g.startTimeUTC,
																					)}
																				</div>
																				<div className="text-slate-300 mt-0.5">
																					{gp.matchupNote}
																				</div>
																			</div>
																			<div className="text-right ml-2 shrink-0">
																				<div className="text-base font-bold text-sky-300">
																					{gp.projectedPoints.toFixed(2)}
																				</div>
																				<div className="text-[10px] text-slate-400">
																					{gp.isCompleted
																						? 'pre-game proj'
																						: isGoalie
																							? 'FP / start'
																							: 'FP'}
																				</div>
																			</div>
																		</div>
																	)
																})}
															</div>
														) : (
															<div className="text-xs text-slate-400">
																No upcoming games scheduled this week.
															</div>
														)}
													</div>
												</td>
											</tr>
										)}
									</Fragment>
								)
							})}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	)
}

function LeagueStandingsTable({
	teams,
	playoffTeamCount,
	currentTeamId,
	opponentTeamId,
	onSelectTeam,
}: {
	teams: ESPNTeamSummary[]
	playoffTeamCount: number
	currentTeamId: number
	opponentTeamId?: number
	onSelectTeam: (teamId: number) => void
}) {
	const formatStreak = (type?: string, len?: number) => {
		if (!type || !len) return '—'
		const prefix = type === 'WIN' ? 'W' : type === 'LOSS' ? 'L' : 'T'
		return `${prefix}${len}`
	}

	return (
		<div className="mb-6">
			<div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-1">
				<h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-300 flex items-center gap-2">
					<FontAwesomeIcon icon={faTrophy} className="h-3.5 w-3.5 text-amber-400" />
					<span>ESPN League Standings</span>
				</h3>
				<span className="text-xs text-slate-400">
					Top {playoffTeamCount} make playoffs • Click any team to scout roster
				</span>
			</div>

			<div className="glass-panel rounded-2xl overflow-hidden">
				<div className="overflow-x-auto">
					<table className="min-w-full divide-y divide-white/10 text-sm">
						<thead className="bg-white/[0.04] text-slate-400 text-[11px] uppercase tracking-wider">
							<tr>
								<th className="px-3.5 py-3 text-left w-14">Rank</th>
								<th className="px-3.5 py-3 text-left">Team</th>
								<th className="px-3.5 py-3 text-center">Record</th>
								<th className="px-3.5 py-3 text-right hidden sm:table-cell">Win %</th>
								<th className="px-3.5 py-3 text-right hidden sm:table-cell">GB</th>
								<th className="px-3.5 py-3 text-right">PF</th>
								<th className="px-3.5 py-3 text-right hidden md:table-cell">PA</th>
								<th className="px-3.5 py-3 text-right hidden md:table-cell">Diff</th>
								<th className="px-3.5 py-3 text-right">Streak</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-white/[0.07]">
							{teams.map((team, idx) => {
								const rec = team.record
								const diff = rec ? rec.pointsFor - rec.pointsAgainst : 0
								const isCurrent = team.id === currentTeamId
								const isOpponent = team.id === opponentTeamId
								const isPlayoffCutoff =
									playoffTeamCount > 0 && idx + 1 === playoffTeamCount && idx + 1 < teams.length

								return (
									<tr
										key={team.id}
										onClick={() => onSelectTeam(team.id)}
										className={`cursor-pointer transition-colors ${
											isCurrent
												? 'bg-sky-500/15 hover:bg-sky-500/20'
												: 'hover:bg-white/[0.05]'
										} ${isPlayoffCutoff ? 'border-b-2 border-b-emerald-400/70' : ''}`}
									>
										<td className="px-3.5 py-3 font-bold">
											<span
												className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs border ${
													idx < playoffTeamCount
														? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
														: 'bg-white/[0.06] text-slate-400 border-white/10'
												}`}
											>
												{team.playoffSeed}
											</span>
										</td>
										<td className="px-3.5 py-3">
											<div className="flex items-center gap-2 flex-wrap">
												<span className="font-semibold text-white">{team.name}</span>
												<span className="text-xs text-slate-400">({team.abbrev})</span>
												{isCurrent && (
													<span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-500/25 text-sky-200 border border-sky-400/35">
														Viewing
													</span>
												)}
												{isOpponent && (
													<span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/25 text-amber-200 border border-amber-400/35">
														This Week&apos;s Opp
													</span>
												)}
											</div>
										</td>
										<td className="px-3.5 py-3 text-center font-medium text-white">
											{rec ? `${rec.wins}-${rec.losses}-${rec.ties}` : '—'}
										</td>
										<td className="px-3.5 py-3 text-right text-slate-200 hidden sm:table-cell">
											{rec ? rec.winPct.toFixed(3) : '—'}
										</td>
										<td className="px-3.5 py-3 text-right text-slate-400 hidden sm:table-cell">
											{rec ? (rec.gamesBack === 0 ? '—' : rec.gamesBack.toFixed(1)) : '—'}
										</td>
										<td className="px-3.5 py-3 text-right font-semibold text-white">
											{rec ? rec.pointsFor.toFixed(1) : '—'}
										</td>
										<td className="px-3.5 py-3 text-right text-slate-400 hidden md:table-cell">
											{rec ? rec.pointsAgainst.toFixed(1) : '—'}
										</td>
										<td
											className={`px-3.5 py-3 text-right font-semibold hidden md:table-cell ${
												diff > 0
													? 'text-emerald-300'
													: diff < 0
														? 'text-rose-300'
														: 'text-slate-300'
											}`}
										>
											{rec ? `${diff > 0 ? '+' : ''}${diff.toFixed(1)}` : '—'}
										</td>
										<td className="px-3.5 py-3 text-right">
											<span
												className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
													rec?.streakType === 'WIN'
														? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
														: rec?.streakType === 'LOSS'
															? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
															: 'bg-white/[0.06] text-slate-300 border-white/10'
												}`}
											>
												{formatStreak(rec?.streakType, rec?.streakLength)}
											</span>
										</td>
									</tr>
								)
							})}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	)
}

export default function MyTeamDashboard() {
	const { scoring, updateScoring } = useScoring()
	const [data, setData] = useState<ESPNMyTeamResponse | null>(null)
	const [needsSetup, setNeedsSetup] = useState<boolean>(false)
	const [loading, setLoading] = useState<boolean>(true)
	const [error, setError] = useState<string | null>(null)
	const [activeTab, setActiveTab] = useState<'my-team' | 'opponent' | 'standings' | 'free-agents'>(() => {
		if (typeof window !== 'undefined') {
			const params = new URLSearchParams(window.location.search)
			const tab = params.get('tab')
			if (tab === 'standings') return 'standings'
			if (tab === 'free-agents') return 'free-agents'
		}
		return 'my-team'
	})
	const [selectedTeamId, setSelectedTeamId] = useState<number | undefined>(undefined)
	const [connectModalOpen, setConnectModalOpen] = useState<boolean>(false)
	const [goalieStartsOverrides, setGoalieStartsOverrides] = useState<Record<number, number | null>>({})
	const [storedConfigVersion, setStoredConfigVersion] = useState(0)

	const storedCredentials = useMemo(() => {
		void storedConfigVersion
		const stored = readStoredESPNConfig()
		return stored.leagueId ? stored : undefined
	}, [storedConfigVersion])

	const loadTeamData = useCallback(
		async (overrideCreds?: ESPNCredentialsInput, teamIdOverride?: number, shouldImportScoring = false) => {
			setLoading(true)
			setError(null)
			try {
				const stored = readStoredESPNConfig()
				const creds: ESPNCredentialsInput = overrideCreds ?? {
					leagueId: stored.leagueId || undefined,
					swid: stored.swid || undefined,
					espnS2: stored.espnS2 || undefined,
				}

				const hasCustomCreds = Boolean(creds.leagueId)
				let response: Response

				if (hasCustomCreds) {
					response = await fetch('/api/external/espn/my-team', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ ...creds, teamId: teamIdOverride }),
					})
				} else {
					const qs = teamIdOverride ? `?teamId=${teamIdOverride}` : ''
					response = await fetch(`/api/external/espn/my-team${qs}`)
				}

				const json = await response.json()
				if (!response.ok) {
					throw new Error(json.error || `Failed to fetch ESPN data (${response.status})`)
				}

				if (json.needsSetup) {
					setData(null)
					setNeedsSetup(true)
					return
				}

				const teamPayload = json as ESPNMyTeamResponse
				setNeedsSetup(false)
				setData(teamPayload)
				setSelectedTeamId(teamPayload.myTeam.team.id)

				if (shouldImportScoring && teamPayload.leagueScoringFromESPN) {
					updateScoring(teamPayload.leagueScoringFromESPN)
				}
			} catch (err) {
				setError(err instanceof Error ? err.message : 'Unable to load ESPN team')
			} finally {
				setLoading(false)
			}
		},
		[updateScoring],
	)

	useEffect(() => {
		loadTeamData()
	}, [loadTeamData])

	const handleSaveESPNConfig = (config: ESPNCredentialsInput, importScoring: boolean) => {
		if (typeof window !== 'undefined' && config.leagueId) {
			window.localStorage.setItem(
				ESPN_STORAGE_KEY,
				JSON.stringify({
					leagueId: config.leagueId || '',
					swid: config.swid || '',
					espnS2: config.espnS2 || '',
				}),
			)
		}
		setGoalieStartsOverrides({})
		setStoredConfigVersion((v) => v + 1)
		loadTeamData(config, undefined, importScoring)
	}

	const handleClearLocalConfig = () => {
		if (typeof window !== 'undefined') {
			window.localStorage.removeItem(ESPN_STORAGE_KEY)
		}
		setGoalieStartsOverrides({})
		setStoredConfigVersion((v) => v + 1)
		loadTeamData({})
	}

	const isScoringSyncedWithESPN = useMemo(() => {
		if (!data?.leagueScoringFromESPN) return true
		return JSON.stringify(scoring) === JSON.stringify(data.leagueScoringFromESPN)
	}, [data, scoring])

	const handleGoalieStartsChange = (espnPlayerId: number, starts: number | null) => {
		setGoalieStartsOverrides((prev) => ({ ...prev, [espnPlayerId]: starts }))
	}

	const computedMyTeam = useMemo(() => {
		if (!data) return null
		return recalculateTeam(data.myTeam, data.leagueTeamMetrics, scoring, goalieStartsOverrides)
	}, [data, scoring, goalieStartsOverrides])

	const computedOpponent = useMemo(() => {
		if (!data?.opponentTeam) return null
		return recalculateTeam(data.opponentTeam, data.leagueTeamMetrics, scoring, goalieStartsOverrides)
	}, [data, scoring, goalieStartsOverrides])

	const suggestions = useMemo(() => {
		if (!computedMyTeam) return []
		return buildStartSitSuggestions(computedMyTeam.roster)
	}, [computedMyTeam])

	const activeTeam = activeTab === 'opponent' && computedOpponent ? computedOpponent : computedMyTeam

	const starters = activeTeam?.roster.filter((p) => p.espn.isStarter) ?? []
	const bench = activeTeam?.roster.filter((p) => p.espn.isBench) ?? []
	const ir = activeTeam?.roster.filter((p) => p.espn.isIR) ?? []

	const myFinal = computedMyTeam?.projectedFinalScore ?? 0
	const oppFinal = computedOpponent?.projectedFinalScore ?? 0
	const totalCombined = myFinal + oppFinal
	const myWinSharePct = totalCombined > 0 ? Math.round((myFinal / totalCombined) * 100) : 50
	const projectedEdge = myFinal - oppFinal
	const hasMatchupStarted = Boolean(
		computedMyTeam &&
			(computedMyTeam.liveScore !== 0 ||
				(computedOpponent?.liveScore ?? 0) !== 0 ||
				computedMyTeam.roster.some((p) => p.completedGamesCount > 0) ||
				computedOpponent?.roster.some((p) => p.completedGamesCount > 0)),
	)
	const expectedGamesDiff =
		computedMyTeam && computedOpponent
			? RoundingService.roundToDecimal(
					(hasMatchupStarted
						? computedMyTeam.starterRemainingExpectedGames - computedOpponent.starterRemainingExpectedGames
						: computedMyTeam.starterExpectedGames - computedOpponent.starterExpectedGames),
					1,
				)
			: 0

	return (
		<div className="w-full">
			{/* Top Controls Bar */}
			<div className="flex flex-wrap items-center justify-between gap-4 mb-6">
				<div>
					<h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
						{data ? `${data.leagueName} — Week ${data.matchupPeriodId}` : 'My ESPN Team'}
					</h1>
					{computedMyTeam && (
						<p className="text-sm text-slate-400 mt-1">
							<span className="text-slate-200 font-medium">{computedMyTeam.team.name}</span>
							{computedMyTeam.team.record
								? ` (${computedMyTeam.team.record.wins}-${computedMyTeam.team.record.losses}-${computedMyTeam.team.record.ties})`
								: ''}
							{' • '}Synced live from ESPN League #{data?.leagueId}
						</p>
					)}
				</div>

				<div className="flex flex-wrap items-center gap-2">
					{data && data.teams.length > 1 && (
						<select
							value={selectedTeamId ?? data.myTeam.team.id}
							onChange={(e) => {
								const nextId = Number(e.target.value)
								setSelectedTeamId(nextId)
								setActiveTab('my-team')
								loadTeamData(undefined, nextId)
							}}
							className="glass-input h-10 rounded-full px-4 text-sm text-white"
							aria-label="Select ESPN Team"
						>
							{data.teams.map((t) => (
								<option key={t.id} value={t.id} className="bg-slate-900 text-white">
									{t.name}
								</option>
							))}
						</select>
					)}

					{data?.leagueScoringFromESPN && (
						<button
							type="button"
							onClick={() => updateScoring(data.leagueScoringFromESPN!)}
							disabled={isScoringSyncedWithESPN}
							className={`flex h-10 items-center gap-2 rounded-full px-3.5 text-sm font-medium border transition-all ${
								isScoringSyncedWithESPN
									? 'bg-emerald-500/15 border-emerald-400/25 text-emerald-300 cursor-default'
									: 'bg-amber-500/25 border-amber-400/40 text-amber-200 hover:bg-amber-500/35'
							}`}
							title="Import this league's ESPN scoring settings into IceEdge"
						>
							<FontAwesomeIcon
								icon={isScoringSyncedWithESPN ? faCheck : faSliders}
								className="h-3.5 w-3.5"
							/>
							<span>{isScoringSyncedWithESPN ? 'Scoring Synced' : 'Sync ESPN Scoring'}</span>
						</button>
					)}

					<button
						type="button"
						onClick={() => loadTeamData(undefined, selectedTeamId)}
						disabled={loading}
						className="glass-button-primary flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold text-white disabled:opacity-50"
					>
						<FontAwesomeIcon
							icon={faArrowsRotate}
							className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
						/>
						<span>{loading ? 'Syncing...' : 'Refresh'}</span>
					</button>

					<button
						type="button"
						onClick={() => setConnectModalOpen(true)}
						className="glass-button flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium text-slate-100"
					>
						<FontAwesomeIcon icon={faGear} className="h-3.5 w-3.5 text-sky-300" />
						<span>ESPN Settings</span>
					</button>
				</div>
			</div>

			{/* Error Banner */}
			{error && (
				<div className="glass-panel rounded-2xl border-rose-400/30 bg-rose-950/35 p-4 mb-6 text-rose-100 flex flex-wrap items-center justify-between gap-3">
					<div>
						<div className="font-semibold">Unable to load ESPN League</div>
						<div className="text-sm text-rose-200/90 mt-0.5">{error}</div>
					</div>
					<button
						type="button"
						onClick={() => setConnectModalOpen(true)}
						className="rounded-full bg-rose-500/30 border border-rose-400/40 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500/40"
					>
						Configure ESPN Connection
					</button>
				</div>
			)}

			{/* Onboarding Empty State */}
			{needsSetup && !loading && !data && (
				<div className="glass-modal max-w-xl mx-auto rounded-3xl p-6 sm:p-8 mt-4">
					<div className="flex flex-col items-center text-center mb-6">
						<IceEdgeCrest className="w-12 h-12 mb-3" />
						<h2 className="text-2xl font-bold tracking-tight text-white">
							Connect Your ESPN Hockey League
						</h2>
						<p className="text-sm text-slate-300 mt-1.5">
							Import your live roster, current matchup opponent, and league scoring rules to get
							ESPN-style weekly projections and start/sit insights.
						</p>
					</div>

					<ESPNConnectionForm
						initialConfig={readStoredESPNConfig()}
						onSave={handleSaveESPNConfig}
						submitLabel="Connect & Load My Team"
					/>
				</div>
			)}

			{/* Loading Skeleton */}
			{loading && !data && (
				<div className="space-y-4 animate-pulse">
					<div className="glass-panel h-44 rounded-3xl" />
					<div className="glass-panel h-24 rounded-2xl" />
					<div className="glass-panel h-96 rounded-2xl" />
				</div>
			)}

			{/* Weekly Matchup Scoreboard */}
			{computedMyTeam && (
				<div className="glass-panel rounded-3xl p-5 sm:p-6 mb-6 relative overflow-hidden">
					<div
						aria-hidden="true"
						className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-40 w-96 rounded-full bg-sky-400/15 blur-3xl"
					/>
					<div className="relative">
						<div className="flex items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-300/80 mb-4">
							{hasMatchupStarted && (
								<span className="inline-flex h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
							)}
							<span>
								Week {data?.matchupPeriodId}{' '}
								{hasMatchupStarted ? 'Live Matchup Scoreboard' : 'Projected Matchup Scoreboard'}
							</span>
						</div>

						<div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
							{/* My Team */}
							<div className="glass-card rounded-2xl p-4 sm:p-5 text-center md:text-left">
								<div className="text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
									Your Team
								</div>
								<div className="text-xl font-bold text-white truncate mt-0.5">
									{computedMyTeam.team.name}
								</div>

								{hasMatchupStarted ? (
									<>
										<div className="mt-2 flex items-baseline justify-center md:justify-start gap-2.5">
											<span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
												{computedMyTeam.liveScore.toFixed(1)}
											</span>
											<span className="text-xs font-medium uppercase tracking-wider text-slate-400">
												pts
											</span>
										</div>
										<div className="mt-2 flex flex-wrap items-center justify-center md:justify-start gap-2">
											<span className="text-sm font-semibold text-sky-300">
												Proj: {computedMyTeam.projectedFinalScore.toFixed(1)}
											</span>
											<PaceBadge delta={computedMyTeam.teamPaceDelta} />
										</div>
										<div className="text-xs text-slate-400 mt-1.5">
											Rem: +{computedMyTeam.starterRemainingProjected.toFixed(1)} FP • Bench:{' '}
											{computedMyTeam.benchProjectedTotal.toFixed(1)}
										</div>
									</>
								) : (
									<>
										<div className="mt-2 flex items-baseline justify-center md:justify-start gap-2">
											<span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
												{computedMyTeam.projectedFinalScore.toFixed(1)}
											</span>
											<span className="text-xs text-slate-400">proj final</span>
										</div>
										<div className="text-xs text-slate-300 mt-1.5">
											Bench: {computedMyTeam.benchProjectedTotal.toFixed(1)} FP
										</div>
									</>
								)}

								<div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs">
									<span className="font-semibold text-sky-300">
										{hasMatchupStarted
											? `${computedMyTeam.starterRemainingExpectedGames.toFixed(1)} GP left`
											: `${computedMyTeam.starterExpectedGames.toFixed(1)} Exp GP`}
									</span>
									<span className="text-slate-400">
										{hasMatchupStarted
											? `of ${computedMyTeam.starterExpectedGames.toFixed(1)} (${computedMyTeam.starterSkaterGames} Skater + ${computedMyTeam.starterGoalieStarts.toFixed(1)} G)`
											: `(${computedMyTeam.starterSkaterGames} Skater + ${computedMyTeam.starterGoalieStarts.toFixed(1)} G)`}
									</span>
								</div>
							</div>

							{/* Center Matchup Edge */}
							<div className="flex flex-col items-center justify-center px-2 py-2">
								{computedOpponent ? (
									<>
										<div
											className={`text-sm font-semibold px-4 py-1.5 rounded-full border ${
												projectedEdge > 0.5
													? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
													: projectedEdge < -0.5
														? 'bg-rose-500/15 text-rose-300 border-rose-400/30'
														: 'bg-white/10 text-slate-200 border-white/15'
											}`}
										>
											{projectedEdge > 0.5
												? `${computedMyTeam.team.abbrev} proj +${projectedEdge.toFixed(1)} FP`
												: projectedEdge < -0.5
													? `${computedOpponent.team.abbrev} proj +${Math.abs(projectedEdge).toFixed(1)} FP`
													: 'Projected Toss-Up'}
										</div>
										<div className="w-full h-3 bg-rose-500/40 rounded-full overflow-hidden mt-4 p-0.5 border border-white/10">
											<div
												className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-500 shadow-[0_0_12px_rgba(52,211,153,0.6)]"
												style={{ width: `${Math.max(10, Math.min(90, myWinSharePct))}%` }}
											/>
										</div>
										<div className="w-full flex justify-between text-[11px] text-slate-300 mt-1.5 px-1">
											<span>
												{computedMyTeam.team.abbrev} ({myWinSharePct}%)
											</span>
											<span>
												{computedOpponent.team.abbrev} ({100 - myWinSharePct}%)
											</span>
										</div>
										<div className="glass-pill mt-3.5 text-xs text-slate-300 px-3.5 py-1.5 rounded-full">
											{hasMatchupStarted ? 'GP Left:' : 'Expected GP:'}{' '}
											<span className="font-semibold text-white">
												{(hasMatchupStarted
													? computedMyTeam.starterRemainingExpectedGames
													: computedMyTeam.starterExpectedGames
												).toFixed(1)}
											</span>{' '}
											vs{' '}
											<span className="font-semibold text-white">
												{(hasMatchupStarted
													? computedOpponent.starterRemainingExpectedGames
													: computedOpponent.starterExpectedGames
												).toFixed(1)}
											</span>
											{Math.abs(expectedGamesDiff) >= 0.1 && (
												<span
													className={`ml-1.5 font-semibold ${
														expectedGamesDiff > 0 ? 'text-emerald-300' : 'text-rose-300'
													}`}
												>
													({expectedGamesDiff > 0 ? '+' : ''}
													{expectedGamesDiff.toFixed(1)})
												</span>
											)}
										</div>
									</>
								) : (
									<div className="text-sm text-slate-300">No active matchup found for this period.</div>
								)}
							</div>

							{/* Opponent Team */}
							{computedOpponent ? (
								<div className="glass-card rounded-2xl p-4 sm:p-5 text-center md:text-right">
									<div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
										Opponent
									</div>
									<div className="text-xl font-bold text-white truncate mt-0.5">
										{computedOpponent.team.name}
									</div>

									{hasMatchupStarted ? (
										<>
											<div className="mt-2 flex items-baseline justify-center md:justify-end gap-2.5">
												<span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
													{computedOpponent.liveScore.toFixed(1)}
												</span>
												<span className="text-xs font-medium uppercase tracking-wider text-slate-400">
													pts
												</span>
											</div>
											<div className="mt-2 flex flex-wrap items-center justify-center md:justify-end gap-2">
												<PaceBadge delta={computedOpponent.teamPaceDelta} />
												<span className="text-sm font-semibold text-sky-300">
													Proj: {computedOpponent.projectedFinalScore.toFixed(1)}
												</span>
											</div>
											<div className="text-xs text-slate-400 mt-1.5">
												Rem: +{computedOpponent.starterRemainingProjected.toFixed(1)} FP •
												Bench: {computedOpponent.benchProjectedTotal.toFixed(1)}
											</div>
										</>
									) : (
										<>
											<div className="mt-2 flex items-baseline justify-center md:justify-end gap-2">
												<span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
													{computedOpponent.projectedFinalScore.toFixed(1)}
												</span>
												<span className="text-xs text-slate-400">proj final</span>
											</div>
											<div className="text-xs text-slate-300 mt-1.5">
												Bench: {computedOpponent.benchProjectedTotal.toFixed(1)} FP
											</div>
										</>
									)}

									<div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-center md:justify-end gap-2 text-xs">
										<span className="font-semibold text-sky-300">
											{hasMatchupStarted
												? `${computedOpponent.starterRemainingExpectedGames.toFixed(1)} GP left`
												: `${computedOpponent.starterExpectedGames.toFixed(1)} Exp GP`}
										</span>
										<span className="text-slate-400">
											{hasMatchupStarted
												? `of ${computedOpponent.starterExpectedGames.toFixed(1)} (${computedOpponent.starterSkaterGames} Skater + ${computedOpponent.starterGoalieStarts.toFixed(1)} G)`
												: `(${computedOpponent.starterSkaterGames} Skater + ${computedOpponent.starterGoalieStarts.toFixed(1)} G)`}
										</span>
									</div>
								</div>
							) : (
								<div className="glass-card rounded-2xl p-5 text-center text-sm text-slate-400">
									Bye Week / No Opponent
								</div>
							)}
						</div>
					</div>
				</div>
			)}

			{/* Start/Sit Insights */}
			{suggestions.length > 0 && activeTab === 'my-team' && (
				<div className="glass-panel rounded-2xl p-4 sm:p-5 mb-6">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300 mb-3">
						Start / Sit Insights
					</h2>
					<ul className="space-y-2.5 text-sm">
						{suggestions.map((item, idx) => (
							<li key={idx} className="flex items-start gap-2.5 text-slate-100">
								<FontAwesomeIcon
									icon={item.type === 'injury' ? faExclamationTriangle : faLightbulb}
									className={`h-4 w-4 mt-0.5 shrink-0 ${
										item.type === 'injury' ? 'text-amber-400' : 'text-emerald-400'
									}`}
								/>
								<span>{item.message}</span>
							</li>
						))}
					</ul>
				</div>
			)}

			{/* Roster / Standings Tabs */}
			{computedMyTeam && (
				<>
					<div className="flex flex-wrap items-center justify-between gap-3 mb-5">
						<div className="glass-pill rounded-full p-1 inline-flex flex-wrap items-center gap-1">
							<button
								type="button"
								onClick={() => setActiveTab('my-team')}
								className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
									activeTab === 'my-team'
										? 'glass-button-primary text-white'
										: 'text-slate-300 hover:text-white hover:bg-white/10'
								}`}
							>
								{computedMyTeam.team.name} ({computedMyTeam.starterProjectedTotal.toFixed(1)} FP)
							</button>
							{computedOpponent && (
								<button
									type="button"
									onClick={() => setActiveTab('opponent')}
									className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
										activeTab === 'opponent'
											? 'glass-button-primary text-white'
											: 'text-slate-300 hover:text-white hover:bg-white/10'
									}`}
								>
									Opponent: {computedOpponent.team.name} (
									{computedOpponent.starterProjectedTotal.toFixed(1)} FP)
								</button>
							)}
							{data && data.teams.length > 0 && (
								<button
									type="button"
									onClick={() => setActiveTab('standings')}
									className={`px-4 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 ${
										activeTab === 'standings'
											? 'glass-button-primary text-white'
											: 'text-slate-300 hover:text-white hover:bg-white/10'
									}`}
								>
									<FontAwesomeIcon icon={faTrophy} className="h-3.5 w-3.5 text-amber-300" />
									<span>League Standings</span>
								</button>
							)}
							<button
								type="button"
								onClick={() => setActiveTab('free-agents')}
								className={`px-4 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 ${
									activeTab === 'free-agents'
										? 'glass-button-primary text-white'
										: 'text-slate-300 hover:text-white hover:bg-white/10'
								}`}
							>
								<FontAwesomeIcon icon={faUserPlus} className="h-3.5 w-3.5 text-emerald-300" />
								<span>Free Agents</span>
							</button>
						</div>

						{activeTab !== 'standings' && activeTab !== 'free-agents' && (
							<p className="text-xs text-slate-400">
								Click any player row for per-game matchups or goalie start overrides.
							</p>
						)}
					</div>

					{activeTab === 'standings' && data ? (
						<LeagueStandingsTable
							teams={data.teams}
							playoffTeamCount={data.playoffTeamCount}
							currentTeamId={computedMyTeam.team.id}
							opponentTeamId={computedOpponent?.team.id}
							onSelectTeam={(teamId) => {
								setSelectedTeamId(teamId)
								setActiveTab('my-team')
								loadTeamData(undefined, teamId)
							}}
						/>
					) : activeTab === 'free-agents' ? (
						<FreeAgentsPanel credentials={storedCredentials} myRoster={computedMyTeam.roster} />
					) : (
						<>
							<RosterTableSection
								title="Active Starters"
								players={starters}
								subtotal={hasMatchupStarted ? activeTeam?.projectedFinalScore : activeTeam?.starterProjectedTotal}
								scoredSubtotal={activeTeam?.liveScore}
								hasMatchupStarted={hasMatchupStarted}
								goalieStartsOverrides={goalieStartsOverrides}
								onGoalieStartsChange={handleGoalieStartsChange}
							/>
							<RosterTableSection
								title="Bench"
								players={bench}
								subtotal={activeTeam?.benchProjectedTotal}
								hasMatchupStarted={hasMatchupStarted}
								goalieStartsOverrides={goalieStartsOverrides}
								onGoalieStartsChange={handleGoalieStartsChange}
							/>
							<RosterTableSection
								title="Injured Reserve"
								players={ir}
								hasMatchupStarted={hasMatchupStarted}
								goalieStartsOverrides={goalieStartsOverrides}
								onGoalieStartsChange={handleGoalieStartsChange}
							/>
						</>
					)}
				</>
			)}

			<ESPNConnectModal
				isOpen={connectModalOpen}
				onClose={() => setConnectModalOpen(false)}
				initialConfig={readStoredESPNConfig()}
				usingEnvCredentials={Boolean(data?.usingEnvCredentials)}
				onSave={handleSaveESPNConfig}
				onClearLocal={handleClearLocalConfig}
			/>
		</div>
	)
}
