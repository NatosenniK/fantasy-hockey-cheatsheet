'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
	faArrowsRotate,
	faCalendarCheck,
	faChevronDown,
	faChevronUp,
	faFire,
	faSearch,
	faTag,
	faUserPlus,
} from '@fortawesome/free-solid-svg-icons'
import {
	ESPNCredentialsInput,
	ESPNFreeAgentsResponse,
	PlayoffScheduleGrade,
	ProjectedFreeAgent,
	ProjectedRosterPlayer,
	TradeSignalType,
	isESPNPlayerRuledOut,
} from '@/app/lib/api/external/espn/espn.types'
import { ScoringSettings } from '@/app/lib/config'
import { LeagueTeamMetrics } from '@/app/lib/api/external/nhl/nhl-teams.types'
import { PlayerStatCalcUtil } from '@/app/utils/calculate-stats.util'
import { DateService } from '@/app/utils/date.util'
import { RoundingService } from '@/app/utils/rounding-util'
import { useScoring } from '@/app/context/scoring-context'
import { PlayerHeadshot } from '../visuals/headshot'
import NHLTeamLogo from '../visuals/team-logo'

type PositionFilter = 'ALL' | 'F' | 'D' | 'G'
type SignalFilter = 'ALL' | 'buy-low' | 'playoff-gem'
type SortMode = 'nextWeek' | 'buyLow' | 'playoffFP' | 'seasonAvg' | 'recentAvg' | 'hotForm' | 'percentOwned'

function PlayoffGradeBadge({ grade }: { grade: PlayoffScheduleGrade }) {
	const styles: Record<PlayoffScheduleGrade, string> = {
		'A+': 'bg-emerald-500/25 text-emerald-200 border-emerald-400/45 shadow-[0_0_8px_rgba(52,211,153,0.2)]',
		A: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
		B: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
		C: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
		D: 'bg-rose-500/20 text-rose-300 border-rose-400/35',
	}
	return (
		<span
			className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${styles[grade]}`}
		>
			{grade}
		</span>
	)
}

function FASignalBadge({ signal }: { signal: TradeSignalType }) {
	if (signal === 'buy-low') {
		return (
			<span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
				<FontAwesomeIcon icon={faTag} className="h-2.5 w-2.5" />
				Buy-Low
			</span>
		)
	}
	if (signal === 'playoff-gem') {
		return (
			<span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/35">
				<FontAwesomeIcon icon={faCalendarCheck} className="h-2.5 w-2.5" />
				Playoff Gem
			</span>
		)
	}
	if (signal === 'sell-high') {
		return (
			<span className="inline-flex items-center text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/30">
				Hot S%
			</span>
		)
	}
	return null
}

function recalculateFreeAgent(
	fa: ProjectedFreeAgent,
	leagueTeamMetrics: LeagueTeamMetrics,
	scoring: ScoringSettings,
): ProjectedFreeAgent {
	const isGoalie = fa.espn.positionGroup === 'G'
	const ruledOut = isESPNPlayerRuledOut({ isIR: false, injuryStatus: fa.espn.injuryStatus })

	const calc = isGoalie
		? PlayerStatCalcUtil.calculateGoalie(fa.playerProfile, fa.nextWeekGames, {}, fa.recentPerformance, {
				leagueTeamMetrics,
				scoring,
			})
		: PlayerStatCalcUtil.calculateSkater(fa.playerProfile, fa.nextWeekGames, {}, fa.recentPerformance, {
				realtimeStats: fa.realtimeStats,
				leagueTeamMetrics,
				scoring,
			})

	const hotFormDelta =
		calc.projectionBreakdown.recentAvgPerGame > 0 && calc.projectionBreakdown.seasonAvgPerGame > 0
			? RoundingService.roundToDecimal(
					calc.projectionBreakdown.recentAvgPerGame - calc.projectionBreakdown.seasonAvgPerGame,
					2,
				)
			: 0

	const expectedPlayoffGames = isGoalie
		? Math.max(
				0,
				Math.min(
					fa.playoffGamesTotal - fa.playoffBackToBacks * 0.65,
					fa.playoffGamesTotal * ((calc.projectionBreakdown.startShare ?? 45) / 100),
				),
			)
		: fa.playoffGamesTotal
	const projectedPlayoffPoints = RoundingService.roundToDecimal(
		calc.projectionBreakdown.projectedPerGame * expectedPlayoffGames,
		1,
	)

	return {
		...fa,
		nextWeekProjectedPoints: ruledOut ? 0 : calc.expectedWeeklyPointTotal,
		nextWeekGameProjections: ruledOut
			? calc.gameProjections.map((gp) => ({ ...gp, projectedPoints: 0 }))
			: calc.gameProjections,
		projectionBreakdown: calc.projectionBreakdown,
		hotFormDelta,
		projectedPlayoffPoints,
	}
}

export default function FreeAgentsPanel({
	credentials,
	myRoster,
}: {
	credentials?: ESPNCredentialsInput
	myRoster: ProjectedRosterPlayer[]
}) {
	const { scoring } = useScoring()
	const [data, setData] = useState<ESPNFreeAgentsResponse | null>(null)
	const [loading, setLoading] = useState<boolean>(true)
	const [error, setError] = useState<string | null>(null)

	const [posFilter, setPosFilter] = useState<PositionFilter>('ALL')
	const [signalFilter, setSignalFilter] = useState<SignalFilter>('ALL')
	const [sortMode, setSortMode] = useState<SortMode>('nextWeek')
	const [searchQuery, setSearchQuery] = useState<string>('')
	const [hideInjured, setHideInjured] = useState<boolean>(true)
	const [minThreeGames, setMinThreeGames] = useState<boolean>(false)
	const [onlyTopPlayoffSched, setOnlyTopPlayoffSched] = useState<boolean>(false)
	const [dropCandidateId, setDropCandidateId] = useState<string>('')
	const [expandedId, setExpandedId] = useState<number | null>(null)

	const loadFreeAgents = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			const hasCustom = Boolean(credentials?.leagueId)
			const response = hasCustom
				? await fetch('/api/external/espn/free-agents', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify(credentials),
					})
				: await fetch('/api/external/espn/free-agents')

			const json = await response.json()
			if (!response.ok) {
				throw new Error(json.error || `Failed to load free agents (${response.status})`)
			}
			if (json.needsSetup) {
				setData(null)
				return
			}
			setData(json as ESPNFreeAgentsResponse)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to load ESPN free agents')
		} finally {
			setLoading(false)
		}
	}, [credentials])

	useEffect(() => {
		loadFreeAgents()
	}, [loadFreeAgents])

	const droppableRoster = useMemo(() => {
		return [...myRoster]
			.filter((p) => p.matched && !p.espn.isIR)
			.sort(
				(a, b) =>
					(a.projectionBreakdown?.seasonAvgPerGame ?? 0) - (b.projectionBreakdown?.seasonAvgPerGame ?? 0),
			)
	}, [myRoster])

	const selectedDropPlayer = useMemo(() => {
		if (!dropCandidateId) return null
		return droppableRoster.find((p) => String(p.espn.espnPlayerId) === dropCandidateId) ?? null
	}, [droppableRoster, dropCandidateId])

	const computedFreeAgents = useMemo(() => {
		if (!data) return []
		return data.freeAgents.map((fa) => recalculateFreeAgent(fa, data.leagueTeamMetrics, scoring))
	}, [data, scoring])

	const filteredFreeAgents = useMemo(() => {
		const q = searchQuery.trim().toLowerCase()

		return computedFreeAgents
			.filter((fa) => {
				if (posFilter !== 'ALL' && fa.espn.positionGroup !== posFilter) return false
				if (signalFilter === 'buy-low' && fa.signal !== 'buy-low') return false
				if (
					signalFilter === 'playoff-gem' &&
					fa.signal !== 'playoff-gem' &&
					fa.playoffScheduleGrade !== 'A+'
				) {
					return false
				}
				if (hideInjured && isESPNPlayerRuledOut({ isIR: false, injuryStatus: fa.espn.injuryStatus })) {
					return false
				}
				if (minThreeGames && fa.nextWeekGames.length < 3) return false
				if (onlyTopPlayoffSched && fa.playoffScheduleGrade !== 'A+' && fa.playoffScheduleGrade !== 'A') {
					return false
				}
				if (q) {
					const nameMatch = fa.espn.fullName.toLowerCase().includes(q)
					const teamMatch = fa.espn.proTeamAbbrev.toLowerCase().includes(q)
					if (!nameMatch && !teamMatch) return false
				}
				return true
			})
			.sort((a, b) => {
				switch (sortMode) {
					case 'buyLow':
						return b.buyLowScore - a.buyLowScore
					case 'playoffFP':
						return (
							b.projectedPlayoffPoints - a.projectedPlayoffPoints ||
							b.playoffGamesTotal - a.playoffGamesTotal
						)
					case 'seasonAvg':
						return b.projectionBreakdown.seasonAvgPerGame - a.projectionBreakdown.seasonAvgPerGame
					case 'recentAvg':
						return b.projectionBreakdown.recentAvgPerGame - a.projectionBreakdown.recentAvgPerGame
					case 'hotForm':
						return b.hotFormDelta - a.hotFormDelta
					case 'percentOwned':
						return b.espn.percentOwned - a.espn.percentOwned
					case 'nextWeek':
					default:
						return b.nextWeekProjectedPoints - a.nextWeekProjectedPoints
				}
			})
			.slice(0, 60)
	}, [
		computedFreeAgents,
		posFilter,
		signalFilter,
		hideInjured,
		minThreeGames,
		onlyTopPlayoffSched,
		searchQuery,
		sortMode,
	])

	if (loading && !data) {
		return (
			<div className="space-y-4 animate-pulse">
				<div className="glass-panel h-24 rounded-2xl" />
				<div className="glass-panel h-96 rounded-2xl" />
			</div>
		)
	}

	if (error) {
		return (
			<div className="glass-panel rounded-2xl border-rose-400/30 bg-rose-950/35 p-5 text-rose-100 flex items-center justify-between gap-3">
				<div>
					<div className="font-semibold">Failed to load Free Agents</div>
					<div className="text-sm text-rose-200/90 mt-0.5">{error}</div>
				</div>
				<button
					type="button"
					onClick={loadFreeAgents}
					className="glass-button rounded-full px-4 py-2 text-sm text-white"
				>
					Retry
				</button>
			</div>
		)
	}

	return (
		<div className="mb-8">
			{/* Header & Next Week Range */}
			<div className="flex flex-wrap items-center justify-between gap-3 mb-4 px-1">
				<div>
					<h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300 flex items-center gap-2">
						<FontAwesomeIcon icon={faUserPlus} className="h-3.5 w-3.5" />
						<span>Available Free Agents &amp; Waivers</span>
					</h3>
					{data && (
						<p className="text-xs text-slate-400 mt-0.5">
							Projections shown for <strong className="text-slate-200">Next Week</strong> (
							{DateService.convertToReadableDate(data.nextWeekRange.startDateStr)} –{' '}
							{DateService.convertToReadableDate(data.nextWeekRange.endDateStr)}) under your exact
							scoring.
						</p>
					)}
				</div>

				<button
					type="button"
					onClick={loadFreeAgents}
					disabled={loading}
					className="glass-button flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-100 disabled:opacity-50"
				>
					<FontAwesomeIcon icon={faArrowsRotate} className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
					<span>{loading ? 'Refreshing...' : 'Refresh Pool'}</span>
				</button>
			</div>

			{/* Filter & Drop/Add Control Panel */}
			<div className="glass-panel rounded-2xl p-4 mb-5 space-y-3.5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					{/* Position & Signal Filters */}
					<div className="flex flex-wrap items-center gap-2">
						<div className="glass-pill rounded-full p-1 inline-flex items-center gap-1">
							{(['ALL', 'F', 'D', 'G'] as PositionFilter[]).map((pos) => (
								<button
									key={pos}
									type="button"
									onClick={() => setPosFilter(pos)}
									className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
										posFilter === pos
											? 'glass-button-primary text-white'
											: 'text-slate-300 hover:text-white hover:bg-white/10'
									}`}
								>
									{pos === 'ALL' ? 'All Pos' : pos}
								</button>
							))}
						</div>

						<div className="glass-pill rounded-full p-1 inline-flex flex-wrap items-center gap-1">
							{(
								[
									{ id: 'ALL', label: 'All FAs' },
									{ id: 'buy-low', label: 'Buy-Low Bounce-Back' },
									{ id: 'playoff-gem', label: 'Playoff Gems' },
								] as const
							).map((sig) => (
								<button
									key={sig.id}
									type="button"
									onClick={() => setSignalFilter(sig.id)}
									className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
										signalFilter === sig.id
											? 'glass-button-primary text-white'
											: 'text-slate-300 hover:text-white hover:bg-white/10'
									}`}
								>
									{sig.label}
								</button>
							))}
						</div>
					</div>

					{/* Sort Selector */}
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-xs text-slate-400">Sort:</span>
						<select
							value={sortMode}
							onChange={(e) => setSortMode(e.target.value as SortMode)}
							className="glass-input rounded-full px-3.5 py-1.5 text-xs font-medium text-white"
						>
							<option value="nextWeek" className="bg-slate-900">
								Next Week Proj
							</option>
							<option value="buyLow" className="bg-slate-900">
								Buy-Low Upside
							</option>
							<option value="playoffFP" className="bg-slate-900">
								Playoff Proj FP
							</option>
							<option value="seasonAvg" className="bg-slate-900">
								Season FP/G
							</option>
							<option value="recentAvg" className="bg-slate-900">
								Recent Form (21d)
							</option>
							<option value="hotForm" className="bg-slate-900">
								Hottest Breakout (+Δ)
							</option>
							<option value="percentOwned" className="bg-slate-900">
								% Rostered
							</option>
						</select>
					</div>
				</div>

				<div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
					{/* Search Box */}
					<div className="relative">
						<FontAwesomeIcon
							icon={faSearch}
							className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
						/>
						<input
							type="text"
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder="Filter by player or team (e.g. FLA)..."
							className="glass-input w-full rounded-full py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-400"
						/>
					</div>

					{/* Drop Candidate Comparison */}
					<div className="flex items-center gap-2">
						<select
							value={dropCandidateId}
							onChange={(e) => setDropCandidateId(e.target.value)}
							className="glass-input w-full rounded-full px-3.5 py-2 text-xs text-white"
							aria-label="Compare pickup against player on your roster"
						>
							<option value="" className="bg-slate-900">
								Compare vs. Drop Candidate...
							</option>
							{droppableRoster.map((p) => (
								<option key={p.espn.espnPlayerId} value={String(p.espn.espnPlayerId)} className="bg-slate-900">
									Drop {p.espn.fullName} ({p.espn.defaultPosition} •{' '}
									{(p.projectionBreakdown?.seasonAvgPerGame ?? 0).toFixed(2)} FP/G)
								</option>
							))}
						</select>
					</div>

					{/* Quick Toggles */}
					<div className="flex flex-wrap items-center justify-start md:justify-end gap-3.5 text-xs text-slate-300">
						<label className="flex items-center gap-1.5 cursor-pointer select-none">
							<input
								type="checkbox"
								checked={hideInjured}
								onChange={(e) => setHideInjured(e.target.checked)}
								className="rounded border-white/20 bg-slate-900 text-sky-400"
							/>
							<span>Hide OUT / IR</span>
						</label>
						<label className="flex items-center gap-1.5 cursor-pointer select-none">
							<input
								type="checkbox"
								checked={minThreeGames}
								onChange={(e) => setMinThreeGames(e.target.checked)}
								className="rounded border-white/20 bg-slate-900 text-sky-400"
							/>
							<span>3+ GP Next Wk</span>
						</label>
						<label className="flex items-center gap-1.5 cursor-pointer select-none">
							<input
								type="checkbox"
								checked={onlyTopPlayoffSched}
								onChange={(e) => setOnlyTopPlayoffSched(e.target.checked)}
								className="rounded border-white/20 bg-slate-900 text-emerald-400"
							/>
							<span>A+ / A Playoffs</span>
						</label>
					</div>
				</div>
			</div>

			{/* Free Agents Table */}
			<div className="glass-panel rounded-2xl overflow-hidden">
				<div className="overflow-x-auto">
					<table className="min-w-full divide-y divide-white/10 text-sm">
						<thead className="bg-white/[0.04] text-slate-400 text-[11px] uppercase tracking-wider">
							<tr>
								<th className="px-3.5 py-3 text-left">Player</th>
								<th className="px-3.5 py-3 text-left">Next Week Schedule</th>
								<th className="px-3.5 py-3 text-center">Playoffs</th>
								<th className="px-3.5 py-3 text-right hidden sm:table-cell">Season</th>
								<th className="px-3.5 py-3 text-right hidden md:table-cell">Recent (21d)</th>
								<th className="px-3.5 py-3 text-right hidden lg:table-cell">% Own</th>
								{selectedDropPlayer && (
									<th className="px-3.5 py-3 text-right">
										vs. {selectedDropPlayer.espn.lastName || selectedDropPlayer.espn.fullName}
									</th>
								)}
								<th className="px-3.5 py-3 text-right">Next Wk Proj</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-white/[0.07]">
							{filteredFreeAgents.length === 0 ? (
								<tr>
									<td
										colSpan={selectedDropPlayer ? 8 : 7}
										className="px-4 py-8 text-center text-sm text-slate-400"
									>
										No free agents match your current filters.
									</td>
								</tr>
							) : (
								filteredFreeAgents.map((fa) => {
									const isExpanded = expandedId === fa.espn.espnPlayerId
									const isGoalie = fa.espn.positionGroup === 'G'
									const ruledOut = isESPNPlayerRuledOut({
										isIR: false,
										injuryStatus: fa.espn.injuryStatus,
									})
									const dropSeasonAvg = selectedDropPlayer?.projectionBreakdown?.seasonAvgPerGame ?? 0
									const seasonDiffVsDrop = selectedDropPlayer
										? fa.projectionBreakdown.seasonAvgPerGame - dropSeasonAvg
										: 0

									return (
										<Fragment key={fa.espn.espnPlayerId}>
											<tr
												onClick={() =>
													setExpandedId(isExpanded ? null : fa.espn.espnPlayerId)
												}
												className={`cursor-pointer transition-colors ${
													isExpanded ? 'bg-sky-500/10' : 'hover:bg-white/[0.05]'
												}`}
											>
												<td className="px-3.5 py-3">
													<div className="flex items-center gap-3">
														<PlayerHeadshot
															width={38}
															height={38}
															imageUrl={fa.playerProfile.headshot}
															className="shrink-0 ring-1 ring-white/15 bg-slate-900/80"
														/>
														<div className="min-w-0">
															<div className="flex items-center gap-1.5 flex-wrap">
																<span className="font-semibold text-white truncate">
																	{fa.espn.fullName}
																</span>
																<span
																	className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border uppercase ${
																		fa.espn.availabilityStatus === 'WAIVERS'
																			? 'bg-amber-500/15 text-amber-300 border-amber-400/25'
																			: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
																	}`}
																>
																	{fa.espn.availabilityStatus === 'WAIVERS' ? 'W' : 'FA'}
																</span>
																{fa.espn.injuryStatus !== 'ACTIVE' && (
																	<span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-400/30 uppercase">
																		{fa.espn.injuryStatus === 'DAY_TO_DAY'
																			? 'DTD'
																			: fa.espn.injuryStatus === 'INJURY_RESERVE'
																				? 'IR'
																				: fa.espn.injuryStatus}
																	</span>
																)}
																<FASignalBadge signal={fa.signal} />
															</div>
															<div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
																<NHLTeamLogo
																	imageUrl={fa.playerProfile.teamLogo}
																	width={16}
																	height={16}
																	alt={fa.espn.proTeamAbbrev}
																/>
																<span>{fa.playerProfile.currentTeamAbbrev}</span>
																<span>•</span>
																<span className="text-sky-300/90 font-medium">
																	{fa.espn.defaultPosition}
																</span>
																{!isGoalie && fa.projectionBreakdown.hasRealtimePeripherals && (
																	<>
																		<span>•</span>
																		<span className="hidden sm:inline">
																			{fa.projectionBreakdown.hitsPerGame?.toFixed(1)}{' '}
																			HIT /{' '}
																			{fa.projectionBreakdown.blocksPerGame?.toFixed(1)}{' '}
																			BLK
																		</span>
																	</>
																)}
															</div>
														</div>
													</div>
												</td>

												<td className="px-3.5 py-3">
													<div className="flex flex-wrap items-center gap-1.5">
														<span className="glass-pill text-[11px] font-bold px-2 py-0.5 rounded-full text-white">
															{fa.nextWeekGames.length} GP
														</span>
														{isGoalie && fa.hasBackToBackNextWeek && (
															<span
																className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30"
																title="Team has a back-to-back next week"
															>
																B2B
															</span>
														)}
														{fa.nextWeekGameProjections.map((gp) => (
															<span
																key={gp.gameId}
																className={`text-[11px] px-2 py-0.5 rounded-full font-medium border ${
																	gp.matchupRating === 'Favorable'
																		? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
																		: gp.matchupRating === 'Tough'
																			? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
																			: 'bg-white/[0.06] text-slate-300 border-white/10'
																}`}
																title={`${gp.matchupNote} • ${gp.projectedPoints.toFixed(2)} FP`}
															>
																{gp.isHome ? 'vs' : '@'} {gp.opponentAbbrev}
															</span>
														))}
													</div>
												</td>

												<td className="px-3.5 py-3 text-center">
													<div className="flex flex-col items-center gap-0.5">
														<div className="flex items-center gap-1.5">
															<PlayoffGradeBadge grade={fa.playoffScheduleGrade} />
															<span className="text-xs font-bold text-white">
																{fa.playoffGamesTotal} GP
															</span>
														</div>
														<div className="text-[10px] text-slate-400">
															{fa.projectedPlayoffPoints.toFixed(1)} FP
														</div>
													</div>
												</td>

												<td className="px-3.5 py-3 text-right font-medium text-white hidden sm:table-cell">
													{fa.projectionBreakdown.seasonAvgPerGame.toFixed(2)}
												</td>

												<td className="px-3.5 py-3 text-right hidden md:table-cell">
													<div className="flex flex-col items-end gap-0.5">
														<span className="text-slate-200 font-medium">
															{fa.projectionBreakdown.recentAvgPerGame > 0
																? fa.projectionBreakdown.recentAvgPerGame.toFixed(2)
																: '—'}
														</span>
														{fa.hotFormDelta >= 0.55 && (
															<span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
																<FontAwesomeIcon icon={faFire} className="h-2.5 w-2.5" />+
																{fa.hotFormDelta.toFixed(1)}
															</span>
														)}
													</div>
												</td>

												<td className="px-3.5 py-3 text-right hidden lg:table-cell">
													<div className="text-slate-200 text-xs font-medium">
														{fa.espn.percentOwned.toFixed(1)}%
													</div>
													{Math.abs(fa.espn.percentChange) >= 0.5 && (
														<div
															className={`text-[10px] font-semibold ${
																fa.espn.percentChange > 0
																	? 'text-emerald-300'
																	: 'text-rose-300'
															}`}
														>
															{fa.espn.percentChange > 0 ? '+' : ''}
															{fa.espn.percentChange.toFixed(1)}%
														</div>
													)}
												</td>

												{selectedDropPlayer && (
													<td className="px-3.5 py-3 text-right">
														<span
															className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
																seasonDiffVsDrop > 0.15
																	? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
																	: seasonDiffVsDrop < -0.15
																		? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
																		: 'bg-white/[0.06] text-slate-300 border-white/10'
															}`}
														>
															{seasonDiffVsDrop > 0 ? '+' : ''}
															{seasonDiffVsDrop.toFixed(2)} FP/G
														</span>
													</td>
												)}

												<td className="px-3.5 py-3 text-right">
													<div className="flex items-center justify-end gap-2.5">
														<div>
															<div
																className={`text-base font-bold ${
																	ruledOut ? 'text-slate-500' : 'text-sky-300'
																}`}
															>
																{fa.nextWeekProjectedPoints.toFixed(2)}
															</div>
															{isGoalie && !ruledOut && (
																<div className="text-[11px] text-slate-400">
																	{fa.projectionBreakdown.projectedStarts} /{' '}
																	{fa.nextWeekGames.length} starts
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
													<td colSpan={selectedDropPlayer ? 8 : 7} className="px-4 py-4">
														<div className="flex flex-col gap-3">
															{fa.signalReasons.length > 0 && (
																<div className="flex flex-wrap items-center gap-2 text-xs bg-white/[0.04] border border-white/10 rounded-xl px-3 py-2">
																	<FASignalBadge signal={fa.signal} />
																	{fa.signalReasons.map((reason, idx) => (
																		<span
																			key={idx}
																			className="text-slate-200 bg-white/[0.06] border border-white/10 rounded-full px-2.5 py-0.5"
																		>
																			{reason}
																		</span>
																	))}
																	{data?.playoffRounds && data.playoffRounds.length > 0 && (
																		<span className="text-slate-400 ml-auto">
																			Playoffs:{' '}
																			{data.playoffRounds
																				.map(
																					(r) =>
																						`R${r.roundNumber}: ${fa.playoffGamesByRound[r.roundNumber] ?? 0} GP`,
																				)
																				.join(' • ')}{' '}
																			(
																			<strong className="text-sky-300">
																				{fa.projectedPlayoffPoints.toFixed(1)} FP
																			</strong>
																			)
																		</span>
																	)}
																</div>
															)}

															<div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
																<span>
																	Season Avg:{' '}
																	<strong className="text-white">
																		{fa.projectionBreakdown.seasonAvgPerGame.toFixed(
																			2,
																		)}{' '}
																		FP/G
																	</strong>
																</span>
																<span className="text-slate-500">•</span>
																<span>
																	Recent 21d:{' '}
																	<strong className="text-white">
																		{fa.projectionBreakdown.recentAvgPerGame.toFixed(
																			2,
																		)}{' '}
																		FP/G
																	</strong>
																</span>
																{!isGoalie &&
																	fa.shootingPct !== null &&
																	fa.shotsPerGame !== null && (
																		<>
																			<span className="text-slate-500">•</span>
																			<span>
																				Shooting:{' '}
																				<strong
																					className={
																						(fa.shootingPctDelta ?? 0) <= -2.5
																							? 'text-emerald-300'
																							: (fa.shootingPctDelta ?? 0) >= 6.5
																								? 'text-amber-300'
																								: 'text-white'
																					}
																				>
																					{fa.shootingPct}% S%
																				</strong>{' '}
																				on {fa.shotsPerGame} SOG/G
																			</span>
																		</>
																	)}
																{!isGoalie && fa.projectionBreakdown.hasRealtimePeripherals && (
																	<>
																		<span className="text-slate-500">•</span>
																		<span>
																			{fa.projectionBreakdown.hitsPerGame?.toFixed(
																				1,
																			)}{' '}
																			HIT/G •{' '}
																			{fa.projectionBreakdown.blocksPerGame?.toFixed(
																				1,
																			)}{' '}
																			BLK/G
																		</span>
																	</>
																)}
																{!isGoalie &&
																	fa.projectionBreakdown.toiTrendPct !== undefined &&
																	Math.abs(fa.projectionBreakdown.toiTrendPct) >= 3 && (
																		<>
																			<span className="text-slate-500">•</span>
																			<span
																				className={
																					fa.projectionBreakdown.toiTrendPct >
																					0
																						? 'text-emerald-300 font-semibold'
																						: 'text-amber-300 font-semibold'
																				}
																			>
																				TOI{' '}
																				{fa.projectionBreakdown.toiTrendPct > 0
																					? '+'
																					: ''}
																				{fa.projectionBreakdown.toiTrendPct}%
																			</span>
																		</>
																	)}
															</div>

															{fa.nextWeekGameProjections.length > 0 ? (
																<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
																	{fa.nextWeekGames.map((g) => {
																		const gp = fa.nextWeekGameProjections.find(
																			(x) => x.gameId === String(g.id),
																		)
																		if (!gp) return null
																		return (
																			<div
																				key={g.id}
																				className="glass-card rounded-xl p-3 text-xs flex justify-between items-center"
																			>
																				<div>
																					<div className="font-semibold text-white">
																						{gp.isHome ? 'vs' : '@'}{' '}
																						{gp.opponentAbbrev}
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
																						{isGoalie ? 'FP / start' : 'FP'}
																					</div>
																				</div>
																			</div>
																		)
																	})}
																</div>
															) : (
																<div className="text-xs text-slate-400">
																	No games scheduled next week.
																</div>
															)}
														</div>
													</td>
												</tr>
											)}
										</Fragment>
									)
								})
							)}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	)
}
