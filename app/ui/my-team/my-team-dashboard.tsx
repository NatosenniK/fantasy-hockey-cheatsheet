'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
	faArrowRight,
	faArrowsRotate,
	faBolt,
	faCalendarCheck,
	faCalendarDays,
	faCheck,
	faExclamationTriangle,
	faGear,
	faChevronDown,
	faChevronUp,
	faSliders,
	faTrophy,
	faUserPlus,
	faWandMagicSparkles,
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
import { computeOptimalLineup, OptimalLineupResult } from '@/app/utils/lineup-optimizer.util'
import { useScoring } from '@/app/context/scoring-context'
import { PlayerHeadshot } from '../visuals/headshot'
import NHLTeamLogo from '../visuals/team-logo'
import { ESPNConnectModal, ESPNConnectionForm, ESPN_STORAGE_KEY, StoredESPNConfig } from './espn-connect-modal'
import FreeAgentsPanel from './free-agents-panel'
import PlayoffOutlookPanel from './playoff-outlook-panel'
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

function formatShortDate(dateStr: string, includeWeekday = false): string {
	const [year, month, day] = dateStr.split('-').map(Number)
	if (!year || !month || !day) return dateStr
	const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
	return new Intl.DateTimeFormat('en-US', {
		timeZone: 'UTC',
		...(includeWeekday ? { weekday: 'short' } : {}),
		month: 'short',
		day: 'numeric',
	}).format(date)
}

const SLOT_SORT_ORDER: Record<string, number> = {
	C: 1,
	LW: 2,
	RW: 3,
	F: 4,
	D: 5,
	UTIL: 6,
	G: 7,
}

function getStarterInjuryWarnings(roster: ProjectedRosterPlayer[]): string[] {
	const warnings: string[] = []
	for (const s of roster) {
		if (s.espn.isStarter && s.espn.injuryStatus && s.espn.injuryStatus !== 'ACTIVE') {
			const statusLabel = s.espn.injuryStatus.replace(/_/g, ' ')
			warnings.push(`${s.espn.fullName} (${s.espn.slotLabel}) is currently listed as ${statusLabel} in an active slot.`)
		}
	}
	return warnings
}

function OptimalLineupCard({
	matchupPeriodId,
	weekOffset,
	optimalLineup,
	injuryWarnings,
	isPreviewActive,
	onTogglePreview,
}: {
	matchupPeriodId: number
	weekOffset: number
	optimalLineup: OptimalLineupResult
	injuryWarnings: string[]
	isPreviewActive: boolean
	onTogglePreview: () => void
}) {
	const hasSwaps = optimalLineup.swaps.length > 0 && optimalLineup.potentialGain >= 0.05
	const isNextWeek = weekOffset > 0

	if (!isNextWeek && !hasSwaps && injuryWarnings.length === 0) return null

	return (
		<div
			className={`glass-panel rounded-2xl p-4 sm:p-5 mb-6 border ${
				isPreviewActive
					? 'border-emerald-400/45 bg-emerald-950/15'
					: isNextWeek
						? 'border-sky-400/30'
						: 'border-white/10'
			}`}
		>
			<div className="flex flex-wrap items-center justify-between gap-3 mb-3">
				<div>
					<div className="flex flex-wrap items-center gap-2">
						<FontAwesomeIcon
							icon={faWandMagicSparkles}
							className={`h-3.5 w-3.5 ${hasSwaps ? 'text-emerald-300' : 'text-sky-300'}`}
						/>
						<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300">
							Week {matchupPeriodId} Optimal Lineup Builder
						</h2>
						{hasSwaps ? (
							<span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
								+{optimalLineup.potentialGain.toFixed(1)} FP Available
							</span>
						) : (
							<span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
								Lineup Optimal ✓
							</span>
						)}
					</div>
					<p className="text-xs text-slate-400 mt-1">
						Current starters:{' '}
						<span className="text-slate-200 font-semibold">{optimalLineup.currentTotal.toFixed(1)} FP</span>
						{' → '}
						Optimal:{' '}
						<span className="text-emerald-300 font-semibold">
							{optimalLineup.optimalTotal.toFixed(1)} FP
						</span>
						{' • '}
						<span>
							{optimalLineup.optimalExpectedGames.toFixed(1)} Exp GP ({optimalLineup.optimalSkaterGames}{' '}
							Skater + {optimalLineup.optimalGoalieStarts.toFixed(1)} G)
						</span>
						{!isNextWeek && hasSwaps && (
							<span className="text-slate-400">
								{' '}
								• Weekly-lock league: switch to Next Week Prep to set upgrades before Monday lock
							</span>
						)}
					</p>
				</div>

				{hasSwaps && (
					<button
						type="button"
						onClick={onTogglePreview}
						className={`h-9 px-4 rounded-full text-xs font-semibold transition-all flex items-center gap-2 ${
							isPreviewActive
								? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/35'
								: 'glass-button-primary text-white'
						}`}
					>
						<FontAwesomeIcon icon={faWandMagicSparkles} className="h-3 w-3" />
						<span>{isPreviewActive ? 'Exit Optimal Preview' : 'Preview Optimal Lineup'}</span>
					</button>
				)}
			</div>

			{injuryWarnings.length > 0 && (
				<ul className="space-y-2 mb-3">
					{injuryWarnings.map((warning, idx) => (
						<li
							key={idx}
							className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2"
						>
							<FontAwesomeIcon
								icon={faExclamationTriangle}
								className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-400"
							/>
							<span>{warning}</span>
						</li>
					))}
				</ul>
			)}

			{hasSwaps ? (
				<div className="space-y-2">
					{optimalLineup.swaps.map((swap) => (
						<div
							key={`${swap.startPlayer.espn.espnPlayerId}-${swap.benchPlayer.espn.espnPlayerId}`}
							className="glass-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
						>
							<div className="flex flex-wrap items-center gap-2 min-w-0">
								<span className="glass-pill px-2 py-0.5 rounded-full text-[10px] font-bold uppercase text-sky-200">
									{swap.slotGroup}
								</span>
								<span className="text-emerald-300 font-semibold">
									Start {swap.startPlayer.espn.fullName}
								</span>
								<span className="text-slate-400">
									({swap.startPlayer.games.length} GP •{' '}
									{swap.startPlayer.expectedWeeklyPointTotal.toFixed(1)} FP)
								</span>
								{swap.startPlayer.hasBackToBack &&
									(swap.startPlayer.espn.defaultPosition === 'G' ||
										swap.startPlayer.playerProfile?.position === 'G') && (
										<span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
											B2B
										</span>
									)}
								<FontAwesomeIcon icon={faArrowRight} className="h-3 w-3 text-slate-500 mx-0.5" />
								<span className="text-slate-300">
									Bench <span className="text-white font-medium">{swap.benchPlayer.espn.fullName}</span>
								</span>
								<span className="text-slate-400">
									({swap.benchPlayer.games.length} GP •{' '}
									{swap.benchPlayer.expectedWeeklyPointTotal.toFixed(1)} FP)
								</span>
								{swap.benchPlayer.hasBackToBack &&
									(swap.benchPlayer.espn.defaultPosition === 'G' ||
										swap.benchPlayer.playerProfile?.position === 'G') && (
										<span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
											B2B
										</span>
									)}
							</div>
							<span className="font-bold text-emerald-300 shrink-0">
								+{swap.pointGain.toFixed(1)} FP
							</span>
						</div>
					))}
				</div>
			) : (
				<div className="text-xs sm:text-sm text-slate-300">
					Your active starters already maximize projected points for Week {matchupPeriodId} under your league&apos;s
					roster slots and scoring rules.
				</div>
			)}
		</div>
	)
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
	optimalPreviewMeta,
}: {
	title: string
	players: ProjectedRosterPlayer[]
	subtotal?: number
	scoredSubtotal?: number
	hasMatchupStarted: boolean
	goalieStartsOverrides: Record<number, number | null>
	onGoalieStartsChange: (espnPlayerId: number, starts: number | null) => void
	optimalPreviewMeta?: {
		assignedSlotByPlayerId: Map<number, string>
		mode: 'starters' | 'bench'
	}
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

								const displaySlotLabel = optimalPreviewMeta
									? optimalPreviewMeta.mode === 'starters'
										? (optimalPreviewMeta.assignedSlotByPlayerId.get(p.espn.espnPlayerId) ??
											p.espn.slotLabel)
										: 'BE'
									: p.espn.slotLabel
								const isPromotedInPreview =
									optimalPreviewMeta?.mode === 'starters' && !p.espn.isStarter
								const isDemotedInPreview = optimalPreviewMeta?.mode === 'bench' && p.espn.isStarter

								return (
									<Fragment key={p.espn.espnPlayerId}>
										<tr
											onClick={() => setExpandedId(isExpanded ? null : p.espn.espnPlayerId)}
											className={`cursor-pointer transition-colors ${
												isExpanded
													? 'bg-sky-500/10'
													: isPromotedInPreview
														? 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.12]'
														: isDemotedInPreview
															? 'bg-amber-500/[0.06] hover:bg-amber-500/[0.11]'
															: 'hover:bg-white/[0.05]'
											}`}
										>
											<td className="px-3.5 py-3 font-semibold text-slate-300">
												<span
													className={`glass-pill inline-block min-w-10 text-center px-2 py-0.5 rounded-full text-xs ${
														isPromotedInPreview
															? 'text-emerald-200 border-emerald-400/35'
															: isDemotedInPreview
																? 'text-amber-200 border-amber-400/35'
																: 'text-slate-200'
													}`}
												>
													{displaySlotLabel}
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
															{isGoalie && p.hasBackToBack && (
																<span
																	className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/35 uppercase"
																	title={`Back-to-back games (${p.backToBackDates.map((d) => formatShortDate(d, true)).join(' & ')}) — backup goalie likely takes 1 start`}
																>
																	<FontAwesomeIcon
																		icon={faBolt}
																		className="h-2.5 w-2.5"
																	/>
																	B2B
																</span>
															)}
															{isPromotedInPreview && (
																<span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 uppercase">
																	Start ▲
																</span>
															)}
															{isDemotedInPreview && (
																<span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/35 uppercase">
																	Bench ▼
																</span>
															)}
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

														{isGoalie && p.hasBackToBack && p.backToBackDates.length > 0 && (
															<div className="flex flex-wrap items-center gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2">
																<FontAwesomeIcon
																	icon={faBolt}
																	className="h-3.5 w-3.5 text-amber-400 shrink-0"
																/>
																<span>
																	<strong>Back-to-Back Alert:</strong>{' '}
																	{p.playerProfile?.currentTeamAbbrev ||
																		p.espn.proTeamAbbrev}{' '}
																	plays on consecutive days (
																	{p.backToBackDates
																		.map((d) => formatShortDate(d, true))
																		.join(', ')}
																	). Starter goalies typically split B2B sets — adjust
																	expected starts below if needed.
																</span>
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
	const [activeTab, setActiveTab] = useState<'my-team' | 'opponent' | 'standings' | 'free-agents' | 'playoffs'>(() => {
		if (typeof window !== 'undefined') {
			const params = new URLSearchParams(window.location.search)
			const tab = params.get('tab')
			if (tab === 'standings') return 'standings'
			if (tab === 'free-agents') return 'free-agents'
			if (tab === 'playoffs') return 'playoffs'
		}
		return 'my-team'
	})
	const [selectedTeamId, setSelectedTeamId] = useState<number | undefined>(undefined)
	const [weekOffset, setWeekOffset] = useState<0 | 1>(0)
	const [previewOptimalLineup, setPreviewOptimalLineup] = useState<boolean>(false)
	const [connectModalOpen, setConnectModalOpen] = useState<boolean>(false)
	const [goalieStartsOverrides, setGoalieStartsOverrides] = useState<Record<number, number | null>>({})
	const [storedConfigVersion, setStoredConfigVersion] = useState(0)

	const storedCredentials = useMemo(() => {
		void storedConfigVersion
		const stored = readStoredESPNConfig()
		return stored.leagueId ? stored : undefined
	}, [storedConfigVersion])

	const loadTeamData = useCallback(
		async (
			overrideCreds?: ESPNCredentialsInput,
			teamIdOverride?: number,
			shouldImportScoring = false,
			weekOffsetOverride = 0,
		) => {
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
						body: JSON.stringify({ ...creds, teamId: teamIdOverride, weekOffset: weekOffsetOverride }),
					})
				} else {
					const params = new URLSearchParams()
					if (teamIdOverride) params.set('teamId', String(teamIdOverride))
					if (weekOffsetOverride > 0) params.set('weekOffset', String(weekOffsetOverride))
					const qs = params.toString() ? `?${params.toString()}` : ''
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
		loadTeamData(undefined, undefined, false, 0)
	}, [loadTeamData])

	const handleSwitchWeek = (nextOffset: 0 | 1) => {
		if (nextOffset === weekOffset) return
		setWeekOffset(nextOffset)
		setPreviewOptimalLineup(false)
		setGoalieStartsOverrides({})
		loadTeamData(undefined, selectedTeamId, false, nextOffset)
	}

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
		setPreviewOptimalLineup(false)
		setStoredConfigVersion((v) => v + 1)
		loadTeamData(config, undefined, importScoring, weekOffset)
	}

	const handleClearLocalConfig = () => {
		if (typeof window !== 'undefined') {
			window.localStorage.removeItem(ESPN_STORAGE_KEY)
		}
		setGoalieStartsOverrides({})
		setPreviewOptimalLineup(false)
		setStoredConfigVersion((v) => v + 1)
		loadTeamData({}, undefined, false, weekOffset)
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

	const optimalLineup = useMemo(() => {
		if (!computedMyTeam || !data) return null
		return computeOptimalLineup(computedMyTeam.roster, data.lineupSlotCounts ?? {})
	}, [computedMyTeam, data])

	const starterInjuryWarnings = useMemo(() => {
		if (!computedMyTeam) return []
		return getStarterInjuryWarnings(computedMyTeam.roster)
	}, [computedMyTeam])

	const isPreviewingOptimal = Boolean(previewOptimalLineup && activeTab === 'my-team' && optimalLineup)

	const optimalBenchTotal = useMemo(() => {
		if (!computedMyTeam || !optimalLineup) return 0
		const sum = computedMyTeam.roster
			.filter((p) => !p.espn.isIR && !optimalLineup.optimalStarterIds.has(p.espn.espnPlayerId))
			.reduce((acc, p) => acc + p.expectedWeeklyPointTotal, 0)
		return RoundingService.roundToDecimal(sum, 2)
	}, [computedMyTeam, optimalLineup])

	const activeTeam = activeTab === 'opponent' && computedOpponent ? computedOpponent : computedMyTeam

	const starters = useMemo(() => {
		if (!activeTeam) return []
		if (isPreviewingOptimal && optimalLineup) {
			return activeTeam.roster
				.filter((p) => optimalLineup.optimalStarterIds.has(p.espn.espnPlayerId))
				.sort((a, b) => {
					const slotA = optimalLineup.assignedSlotByPlayerId.get(a.espn.espnPlayerId) ?? 'Z'
					const slotB = optimalLineup.assignedSlotByPlayerId.get(b.espn.espnPlayerId) ?? 'Z'
					const orderDiff = (SLOT_SORT_ORDER[slotA] ?? 99) - (SLOT_SORT_ORDER[slotB] ?? 99)
					if (orderDiff !== 0) return orderDiff
					return b.expectedWeeklyPointTotal - a.expectedWeeklyPointTotal
				})
		}
		return activeTeam.roster.filter((p) => p.espn.isStarter)
	}, [activeTeam, isPreviewingOptimal, optimalLineup])

	const bench = useMemo(() => {
		if (!activeTeam) return []
		if (isPreviewingOptimal && optimalLineup) {
			return activeTeam.roster
				.filter((p) => !p.espn.isIR && !optimalLineup.optimalStarterIds.has(p.espn.espnPlayerId))
				.sort((a, b) => b.expectedWeeklyPointTotal - a.expectedWeeklyPointTotal)
		}
		return activeTeam.roster.filter((p) => p.espn.isBench)
	}, [activeTeam, isPreviewingOptimal, optimalLineup])

	const ir = activeTeam?.roster.filter((p) => p.espn.isIR) ?? []

	const isFutureWeek = (data?.weekOffset ?? weekOffset) > 0
	const hasMatchupStarted = Boolean(
		!isFutureWeek &&
			computedMyTeam &&
			(computedMyTeam.liveScore !== 0 ||
				(computedOpponent?.liveScore ?? 0) !== 0 ||
				computedMyTeam.roster.some((p) => p.completedGamesCount > 0) ||
				computedOpponent?.roster.some((p) => p.completedGamesCount > 0)),
	)

	const displayedMyProjectedFinal =
		isPreviewingOptimal && optimalLineup && !hasMatchupStarted
			? optimalLineup.optimalTotal
			: (computedMyTeam?.projectedFinalScore ?? 0)
	const displayedMyBenchTotal =
		isPreviewingOptimal && optimalLineup ? optimalBenchTotal : (computedMyTeam?.benchProjectedTotal ?? 0)
	const displayedMyExpGP =
		isPreviewingOptimal && optimalLineup
			? optimalLineup.optimalExpectedGames
			: (computedMyTeam?.starterExpectedGames ?? 0)
	const displayedMySkaterGP =
		isPreviewingOptimal && optimalLineup
			? optimalLineup.optimalSkaterGames
			: (computedMyTeam?.starterSkaterGames ?? 0)
	const displayedMyGoalieStarts =
		isPreviewingOptimal && optimalLineup
			? optimalLineup.optimalGoalieStarts
			: (computedMyTeam?.starterGoalieStarts ?? 0)

	const myFinal = displayedMyProjectedFinal
	const oppFinal = computedOpponent?.projectedFinalScore ?? 0
	const totalCombined = myFinal + oppFinal
	const myWinSharePct = totalCombined > 0 ? Math.round((myFinal / totalCombined) * 100) : 50
	const projectedEdge = myFinal - oppFinal
	const expectedGamesDiff =
		computedMyTeam && computedOpponent
			? RoundingService.roundToDecimal(
					hasMatchupStarted
						? computedMyTeam.starterRemainingExpectedGames - computedOpponent.starterRemainingExpectedGames
						: displayedMyExpGP - computedOpponent.starterExpectedGames,
					1,
				)
			: 0

	const weekRangeLabel = data?.weekRange
		? `${formatShortDate(data.weekRange.startDateStr)} – ${formatShortDate(data.weekRange.endDateStr)}`
		: null

	return (
		<div className="w-full">
			{/* Top Controls Bar */}
			<div className="flex flex-wrap items-center justify-between gap-4 mb-6">
				<div>
					<div className="flex flex-wrap items-center gap-2.5">
						<h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
							{data ? `${data.leagueName} — Week ${data.matchupPeriodId}` : 'My ESPN Team'}
						</h1>
						{isFutureWeek && (
							<span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/35">
								Next Week Lock Prep
							</span>
						)}
					</div>
					{computedMyTeam && (
						<p className="text-sm text-slate-400 mt-1">
							<span className="text-slate-200 font-medium">{computedMyTeam.team.name}</span>
							{computedMyTeam.team.record
								? ` (${computedMyTeam.team.record.wins}-${computedMyTeam.team.record.losses}-${computedMyTeam.team.record.ties})`
								: ''}
							{weekRangeLabel ? ` • ${weekRangeLabel}` : ''}
							{' • '}Synced live from ESPN League #{data?.leagueId}
						</p>
					)}
				</div>

				<div className="flex flex-wrap items-center gap-2">
					{data && (
						<div className="glass-pill rounded-full p-1 inline-flex items-center gap-1">
							<button
								type="button"
								onClick={() => handleSwitchWeek(0)}
								disabled={loading}
								className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 ${
									weekOffset === 0
										? 'glass-button-primary text-white'
										: 'text-slate-300 hover:text-white hover:bg-white/10'
								}`}
							>
								<span>This Week (Wk {data.currentMatchupPeriodId})</span>
							</button>
							<button
								type="button"
								onClick={() => handleSwitchWeek(1)}
								disabled={loading}
								className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 ${
									weekOffset === 1
										? 'glass-button-primary text-white'
										: 'text-slate-300 hover:text-white hover:bg-white/10'
								}`}
							>
								<FontAwesomeIcon icon={faCalendarDays} className="h-3 w-3 text-sky-300" />
								<span>Next Week (Wk {data.currentMatchupPeriodId + 1})</span>
							</button>
						</div>
					)}

					{data && data.teams.length > 1 && (
						<select
							value={selectedTeamId ?? data.myTeam.team.id}
							onChange={(e) => {
								const nextId = Number(e.target.value)
								setSelectedTeamId(nextId)
								setPreviewOptimalLineup(false)
								setActiveTab('my-team')
								loadTeamData(undefined, nextId, false, weekOffset)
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
						onClick={() => loadTeamData(undefined, selectedTeamId, false, weekOffset)}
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
							<div
								className={`glass-card rounded-2xl p-4 sm:p-5 text-center md:text-left ${
									isPreviewingOptimal ? 'border-emerald-400/40' : ''
								}`}
							>
								<div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
									<div className="text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
										Your Team
									</div>
									{isPreviewingOptimal && optimalLineup && (
										<span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
											Optimal Preview (+{optimalLineup.potentialGain.toFixed(1)})
										</span>
									)}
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
											{displayedMyBenchTotal.toFixed(1)}
										</div>
									</>
								) : (
									<>
										<div className="mt-2 flex items-baseline justify-center md:justify-start gap-2">
											<span
												className={`text-4xl sm:text-5xl font-extrabold tracking-tight ${
													isPreviewingOptimal ? 'text-emerald-300' : 'text-white'
												}`}
											>
												{displayedMyProjectedFinal.toFixed(1)}
											</span>
											<span className="text-xs text-slate-400">
												{isPreviewingOptimal ? 'optimal proj' : 'proj final'}
											</span>
										</div>
										<div className="text-xs text-slate-300 mt-1.5">
											Bench: {displayedMyBenchTotal.toFixed(1)} FP
										</div>
									</>
								)}

								<div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs">
									<span className="font-semibold text-sky-300">
										{hasMatchupStarted
											? `${computedMyTeam.starterRemainingExpectedGames.toFixed(1)} GP left`
											: `${displayedMyExpGP.toFixed(1)} Exp GP`}
									</span>
									<span className="text-slate-400">
										{hasMatchupStarted
											? `of ${computedMyTeam.starterExpectedGames.toFixed(1)} (${computedMyTeam.starterSkaterGames} Skater + ${computedMyTeam.starterGoalieStarts.toFixed(1)} G)`
											: `(${displayedMySkaterGP} Skater + ${displayedMyGoalieStarts.toFixed(1)} G)`}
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
													: displayedMyExpGP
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

			{/* Optimal Lineup Builder & Injury Warnings */}
			{data && optimalLineup && activeTab === 'my-team' && (
				<OptimalLineupCard
					matchupPeriodId={data.matchupPeriodId}
					weekOffset={data.weekOffset ?? weekOffset}
					optimalLineup={optimalLineup}
					injuryWarnings={starterInjuryWarnings}
					isPreviewActive={previewOptimalLineup}
					onTogglePreview={() => setPreviewOptimalLineup((prev) => !prev)}
				/>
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
							<button
								type="button"
								onClick={() => setActiveTab('playoffs')}
								className={`px-4 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 ${
									activeTab === 'playoffs'
										? 'glass-button-primary text-white'
										: 'text-slate-300 hover:text-white hover:bg-white/10'
								}`}
							>
								<FontAwesomeIcon icon={faCalendarCheck} className="h-3.5 w-3.5 text-sky-300" />
								<span>Playoffs &amp; Trades</span>
							</button>
						</div>

						{activeTab !== 'standings' && activeTab !== 'free-agents' && activeTab !== 'playoffs' && (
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
								setPreviewOptimalLineup(false)
								setActiveTab('my-team')
								loadTeamData(undefined, teamId, false, weekOffset)
							}}
						/>
					) : activeTab === 'free-agents' ? (
						<FreeAgentsPanel credentials={storedCredentials} myRoster={computedMyTeam.roster} />
					) : activeTab === 'playoffs' ? (
						<PlayoffOutlookPanel credentials={storedCredentials} teamId={computedMyTeam.team.id} />
					) : (
						<>
							<RosterTableSection
								title={isPreviewingOptimal ? 'Optimal Starters (Preview)' : 'Active Starters'}
								players={starters}
								subtotal={
									isPreviewingOptimal && optimalLineup
										? optimalLineup.optimalTotal
										: hasMatchupStarted
											? activeTeam?.projectedFinalScore
											: activeTeam?.starterProjectedTotal
								}
								scoredSubtotal={isPreviewingOptimal ? undefined : activeTeam?.liveScore}
								hasMatchupStarted={hasMatchupStarted && !isPreviewingOptimal}
								goalieStartsOverrides={goalieStartsOverrides}
								onGoalieStartsChange={handleGoalieStartsChange}
								optimalPreviewMeta={
									isPreviewingOptimal && optimalLineup
										? {
												assignedSlotByPlayerId: optimalLineup.assignedSlotByPlayerId,
												mode: 'starters',
											}
										: undefined
								}
							/>
							<RosterTableSection
								title={isPreviewingOptimal ? 'Optimal Bench (Preview)' : 'Bench'}
								players={bench}
								subtotal={
									isPreviewingOptimal
										? optimalBenchTotal
										: hasMatchupStarted
											? RoundingService.roundToDecimal(
													bench.reduce((sum, p) => sum + p.liveUpdatedProjection, 0),
													2,
												)
											: activeTeam?.benchProjectedTotal
								}
								scoredSubtotal={
									isPreviewingOptimal
										? undefined
										: RoundingService.roundToDecimal(
												bench.reduce((sum, p) => sum + p.actualWeekPoints, 0),
												2,
											)
								}
								hasMatchupStarted={hasMatchupStarted && !isPreviewingOptimal}
								goalieStartsOverrides={goalieStartsOverrides}
								onGoalieStartsChange={handleGoalieStartsChange}
								optimalPreviewMeta={
									isPreviewingOptimal && optimalLineup
										? {
												assignedSlotByPlayerId: optimalLineup.assignedSlotByPlayerId,
												mode: 'bench',
											}
										: undefined
								}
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
