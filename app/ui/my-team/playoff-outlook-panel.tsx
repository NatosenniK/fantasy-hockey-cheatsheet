'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
	faArrowsRotate,
	faBolt,
	faCalendarCheck,
	faFire,
	faMagnifyingGlass,
	faScaleBalanced,
	faShieldHalved,
	faTableCells,
	faTag,
} from '@fortawesome/free-solid-svg-icons'
import {
	ESPNCredentialsInput,
	ESPNPlayoffOutlookResponse,
	PlayoffRosterPlayerInsight,
	PlayoffScheduleGrade,
	TradeSignalType,
} from '@/app/lib/api/external/espn/espn.types'
import { useScoring } from '@/app/context/scoring-context'
import { PlayerHeadshot } from '../visuals/headshot'
import NHLTeamLogo from '../visuals/team-logo'

function formatShortDate(dateStr: string): string {
	const [year, month, day] = dateStr.split('-').map(Number)
	if (!year || !month || !day) return dateStr
	const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
	return new Intl.DateTimeFormat('en-US', {
		timeZone: 'UTC',
		month: 'short',
		day: 'numeric',
	}).format(date)
}

function GradeBadge({ grade }: { grade: PlayoffScheduleGrade }) {
	const styles: Record<PlayoffScheduleGrade, string> = {
		'A+': 'bg-emerald-500/25 text-emerald-200 border-emerald-400/45 shadow-[0_0_10px_rgba(52,211,153,0.2)]',
		A: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
		B: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
		C: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
		D: 'bg-rose-500/20 text-rose-300 border-rose-400/35',
	}
	return (
		<span
			className={`inline-flex items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded-full text-[11px] font-bold border ${styles[grade]}`}
		>
			{grade}
		</span>
	)
}

function SignalBadge({ signal, isMyRoster = false }: { signal: TradeSignalType; isMyRoster?: boolean }) {
	if (signal === 'buy-low') {
		return (
			<span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
				<FontAwesomeIcon icon={faTag} className="h-2.5 w-2.5" />
				{isMyRoster ? 'Hold (Buy-Low)' : 'Buy-Low'}
			</span>
		)
	}
	if (signal === 'playoff-gem') {
		return (
			<span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/35">
				<FontAwesomeIcon icon={faFire} className="h-2.5 w-2.5" />
				{isMyRoster ? 'Playoff Hold' : 'Playoff Gem'}
			</span>
		)
	}
	if (signal === 'sell-high') {
		return (
			<span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/35">
				Sell-High
			</span>
		)
	}
	if (signal === 'playoff-fade') {
		return (
			<span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-400/35">
				{isMyRoster ? 'Schedule Fade' : 'Light Sched'}
			</span>
		)
	}
	return null
}

function WeekCell({ games }: { games: number }) {
	const colorClass =
		games >= 4
			? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40 font-bold'
			: games === 3
				? 'bg-sky-500/15 text-sky-200 border-sky-400/25 font-semibold'
				: games === 2
					? 'bg-amber-500/15 text-amber-200 border-amber-400/25 font-medium'
					: 'bg-rose-500/20 text-rose-300 border-rose-400/35 font-medium'

	return (
		<span className={`inline-flex items-center justify-center w-8 h-7 rounded-lg text-xs border ${colorClass}`}>
			{games}
		</span>
	)
}

export default function PlayoffOutlookPanel({
	credentials,
	teamId,
}: {
	credentials?: ESPNCredentialsInput
	teamId?: number
}) {
	const { scoring } = useScoring()
	const [data, setData] = useState<ESPNPlayoffOutlookResponse | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)

	const [subView, setSubView] = useState<'trade-targets' | 'my-roster' | 'heatmap'>('trade-targets')

	// Trade Target Scanner filters
	const [posFilter, setPosFilter] = useState<'ALL' | 'F' | 'D' | 'G'>('ALL')
	const [signalFilter, setSignalFilter] = useState<'all' | 'buy-low' | 'playoff-gem' | 'sellers'>('all')
	const [onlyTopSchedule, setOnlyTopSchedule] = useState(false)
	const [onlyBargainKeepers, setOnlyBargainKeepers] = useState(false)
	const [ownerTeamFilter, setOwnerTeamFilter] = useState<string>('ALL')
	const [searchQuery, setSearchQuery] = useState('')
	const [targetSort, setTargetSort] = useState<'score' | 'playoffFP' | 'playoffGP' | 'projPerGame'>('score')

	// My Roster sort
	const [myRosterSort, setMyRosterSort] = useState<'playoffFP' | 'playoffGP' | 'sellFirst'>('playoffFP')

	// Heatmap sort
	const [heatmapSort, setHeatmapSort] = useState<'total' | 'r1' | 'r2' | 'myRoster'>('total')

	const fetchOutlook = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			const hasCustomCreds = Boolean(credentials?.leagueId)
			let res: Response
			if (hasCustomCreds) {
				res = await fetch('/api/external/espn/playoff-outlook', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ ...credentials, teamId, scoring }),
				})
			} else {
				res = await fetch('/api/external/espn/playoff-outlook', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ teamId, scoring }),
				})
			}
			const json = await res.json()
			if (!res.ok) {
				throw new Error(json.error || `Failed to load playoff outlook (${res.status})`)
			}
			setData(json as ESPNPlayoffOutlookResponse)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to load playoff outlook')
		} finally {
			setLoading(false)
		}
	}, [credentials, teamId, scoring])

	useEffect(() => {
		fetchOutlook()
	}, [fetchOutlook])

	const myPlayersByNHLTeam = useMemo(() => {
		const map = new Map<string, PlayoffRosterPlayerInsight[]>()
		for (const p of data?.myRosterOutlook ?? []) {
			const list = map.get(p.teamAbbrev) ?? []
			list.push(p)
			map.set(p.teamAbbrev, list)
		}
		return map
	}, [data])

	const ownerTeamOptions = useMemo(() => {
		if (!data) return []
		const seen = new Map<number, { id: number; name: string; seed: number; out: boolean }>()
		for (const p of data.tradeTargets) {
			if (!seen.has(p.ownerTeamId)) {
				seen.set(p.ownerTeamId, {
					id: p.ownerTeamId,
					name: p.ownerTeamName,
					seed: p.ownerPlayoffSeed,
					out: p.isOwnerOutOfPlayoffs,
				})
			}
		}
		return Array.from(seen.values()).sort((a, b) => a.seed - b.seed)
	}, [data])

	const filteredTargets = useMemo(() => {
		if (!data) return []
		const q = searchQuery.trim().toLowerCase()
		const list = data.tradeTargets.filter((p) => {
			if (posFilter !== 'ALL' && p.positionGroup !== posFilter) return false
			if (signalFilter === 'buy-low' && p.signal !== 'buy-low') return false
			if (signalFilter === 'playoff-gem' && p.signal !== 'playoff-gem' && p.scheduleGrade !== 'A+') return false
			if (signalFilter === 'sellers' && !p.isOwnerOutOfPlayoffs) return false
			if (onlyTopSchedule && p.scheduleGrade !== 'A+' && p.scheduleGrade !== 'A') return false
			if (onlyBargainKeepers && !(typeof p.keeperValue === 'number' && p.keeperValue > 0 && p.keeperValue <= 12)) {
				return false
			}
			if (ownerTeamFilter !== 'ALL' && String(p.ownerTeamId) !== ownerTeamFilter) return false
			if (
				q &&
				!p.fullName.toLowerCase().includes(q) &&
				!p.teamAbbrev.toLowerCase().includes(q) &&
				!p.ownerTeamName.toLowerCase().includes(q)
			) {
				return false
			}
			return true
		})

		return [...list].sort((a, b) => {
			if (targetSort === 'playoffFP') return b.projectedPlayoffPoints - a.projectedPlayoffPoints
			if (targetSort === 'playoffGP') {
				return b.totalPlayoffGames - a.totalPlayoffGames || b.projectedPlayoffPoints - a.projectedPlayoffPoints
			}
			if (targetSort === 'projPerGame') return b.projectedPerGame - a.projectedPerGame
			return b.tradeTargetScore - a.tradeTargetScore
		})
	}, [
		data,
		posFilter,
		signalFilter,
		onlyTopSchedule,
		onlyBargainKeepers,
		ownerTeamFilter,
		searchQuery,
		targetSort,
	])

	const sortedMyRoster = useMemo(() => {
		if (!data) return []
		return [...data.myRosterOutlook].sort((a, b) => {
			if (myRosterSort === 'playoffGP') {
				return b.totalPlayoffGames - a.totalPlayoffGames || b.projectedPlayoffPoints - a.projectedPlayoffPoints
			}
			if (myRosterSort === 'sellFirst') {
				const rank = (s: TradeSignalType) =>
					s === 'sell-high' ? 0 : s === 'playoff-fade' ? 1 : s === 'neutral' ? 2 : 3
				const diff = rank(a.signal) - rank(b.signal)
				if (diff !== 0) return diff
				return a.totalPlayoffGames - b.totalPlayoffGames
			}
			return b.projectedPlayoffPoints - a.projectedPlayoffPoints
		})
	}, [data, myRosterSort])

	const sortedHeatmap = useMemo(() => {
		if (!data) return []
		return [...data.teamSchedules].sort((a, b) => {
			if (heatmapSort === 'r1') {
				return (b.gamesByRound[1] ?? 0) - (a.gamesByRound[1] ?? 0) || b.totalPlayoffGames - a.totalPlayoffGames
			}
			if (heatmapSort === 'r2') {
				const lastRound = data.rounds[data.rounds.length - 1]?.roundNumber ?? 2
				return (
					(b.gamesByRound[lastRound] ?? 0) - (a.gamesByRound[lastRound] ?? 0) ||
					b.totalPlayoffGames - a.totalPlayoffGames
				)
			}
			if (heatmapSort === 'myRoster') {
				const myA = myPlayersByNHLTeam.get(a.teamAbbrev)?.length ?? 0
				const myB = myPlayersByNHLTeam.get(b.teamAbbrev)?.length ?? 0
				if (myB !== myA) return myB - myA
				return b.totalPlayoffGames - a.totalPlayoffGames
			}
			return b.totalPlayoffGames - a.totalPlayoffGames
		})
	}, [data, heatmapSort, myPlayersByNHLTeam])

	const myRosterStats = useMemo(() => {
		const roster = data?.myRosterOutlook ?? []
		if (roster.length === 0) return { avgGP: 0, totalFP: 0, strongCount: 0, fadeCount: 0 }
		const avgGP = roster.reduce((s, p) => s + p.totalPlayoffGames, 0) / roster.length
		const totalFP = roster.reduce((s, p) => s + p.projectedPlayoffPoints, 0)
		const strongCount = roster.filter((p) => p.scheduleGrade === 'A+' || p.scheduleGrade === 'A').length
		const fadeCount = roster.filter((p) => p.signal === 'sell-high' || p.signal === 'playoff-fade').length
		return { avgGP, totalFP, strongCount, fadeCount }
	}, [data])

	if (loading && !data) {
		return (
			<div className="space-y-4 animate-pulse">
				<div className="glass-panel h-28 rounded-2xl" />
				<div className="glass-panel h-16 rounded-2xl" />
				<div className="glass-panel h-96 rounded-2xl" />
			</div>
		)
	}

	if (error && !data) {
		return (
			<div className="glass-panel rounded-2xl border-rose-400/30 bg-rose-950/35 p-5 text-rose-100 flex flex-wrap items-center justify-between gap-3">
				<div>
					<div className="font-semibold">Unable to load Playoff Outlook & Trade Scanner</div>
					<div className="text-sm text-rose-200/90 mt-0.5">{error}</div>
				</div>
				<button
					type="button"
					onClick={fetchOutlook}
					className="glass-button rounded-full px-4 py-2 text-sm font-medium text-white"
				>
					Retry
				</button>
			</div>
		)
	}

	if (!data) return null

	return (
		<div className="space-y-5">
			{/* Playoff Calendar Summary Header */}
			<div className="glass-panel rounded-2xl p-4 sm:p-5">
				<div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
					<div>
						<div className="flex items-center gap-2">
							<FontAwesomeIcon icon={faCalendarCheck} className="h-4 w-4 text-sky-300" />
							<h2 className="text-sm sm:text-base font-bold text-white">
								{data.leagueName} Playoff Blueprint & Trade Scanner
							</h2>
						</div>
						<p className="text-xs text-slate-400 mt-0.5">
							Top {data.playoffTeamCount} make playoffs • Exact NHL games across all {data.weeks.length}{' '}
							playoff weeks • Weekly-lock &amp; keeper trade intelligence
						</p>
					</div>

					<button
						type="button"
						onClick={fetchOutlook}
						disabled={loading}
						className="glass-button h-9 px-3.5 rounded-full text-xs font-medium text-slate-200 flex items-center gap-1.5 disabled:opacity-50"
					>
						<FontAwesomeIcon icon={faArrowsRotate} className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
						<span>{loading ? 'Refreshing...' : 'Refresh'}</span>
					</button>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
					{data.rounds.map((r) => (
						<div key={r.roundNumber} className="glass-card rounded-xl px-3.5 py-2.5">
							<div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
								Round {r.roundNumber} • {r.label}
							</div>
							<div className="text-sm font-bold text-white mt-0.5">
								{formatShortDate(r.startDateStr)} – {formatShortDate(r.endDateStr)}
							</div>
							<div className="text-[11px] text-slate-400 mt-0.5">
								Matchup Period {r.matchupPeriodId} ({r.weeks.length}{' '}
								{r.weeks.length === 1 ? 'week' : 'weeks'})
							</div>
						</div>
					))}
					<div className="glass-card rounded-xl px-3.5 py-2.5">
						<div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
							{data.myTeamName} Playoff Avg
						</div>
						<div className="text-sm font-bold text-white mt-0.5">
							{myRosterStats.avgGP.toFixed(1)} GP / player
						</div>
						<div className="text-[11px] text-slate-400 mt-0.5">
							{myRosterStats.strongCount} A+/A holds • {myRosterStats.fadeCount} sell/fade alerts
						</div>
					</div>
					<div className="glass-card rounded-xl px-3.5 py-2.5">
						<div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
							League Trade Pool
						</div>
						<div className="text-sm font-bold text-white mt-0.5">
							{data.tradeTargets.filter((p) => p.signal === 'buy-low').length} Buy-Low Targets
						</div>
						<div className="text-[11px] text-slate-400 mt-0.5">
							{data.tradeTargets.filter((p) => p.isOwnerOutOfPlayoffs).length} players on non-playoff
							teams
						</div>
					</div>
				</div>
			</div>

			{/* Sub-View Switcher */}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="glass-pill rounded-full p-1 inline-flex flex-wrap items-center gap-1">
					<button
						type="button"
						onClick={() => setSubView('trade-targets')}
						className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
							subView === 'trade-targets'
								? 'glass-button-primary text-white'
								: 'text-slate-300 hover:text-white hover:bg-white/10'
						}`}
					>
						<FontAwesomeIcon icon={faScaleBalanced} className="h-3.5 w-3.5 text-emerald-300" />
						<span>Trade Target Scanner</span>
					</button>
					<button
						type="button"
						onClick={() => setSubView('my-roster')}
						className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
							subView === 'my-roster'
								? 'glass-button-primary text-white'
								: 'text-slate-300 hover:text-white hover:bg-white/10'
						}`}
					>
						<FontAwesomeIcon icon={faShieldHalved} className="h-3.5 w-3.5 text-sky-300" />
						<span>My Roster Playoff Grade</span>
					</button>
					<button
						type="button"
						onClick={() => setSubView('heatmap')}
						className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
							subView === 'heatmap'
								? 'glass-button-primary text-white'
								: 'text-slate-300 hover:text-white hover:bg-white/10'
						}`}
					>
						<FontAwesomeIcon icon={faTableCells} className="h-3.5 w-3.5 text-amber-300" />
						<span>32-Team Schedule Heatmap</span>
					</button>
				</div>
			</div>

			{/* SUB-VIEW 1: TRADE TARGET SCANNER */}
			{subView === 'trade-targets' && (
				<div className="space-y-4">
					<div className="glass-panel rounded-2xl p-4 flex flex-col gap-3">
						<div className="flex flex-wrap items-center gap-2">
							{/* Position filter */}
							<div className="glass-pill rounded-full p-1 inline-flex items-center gap-1">
								{(['ALL', 'F', 'D', 'G'] as const).map((pos) => (
									<button
										key={pos}
										type="button"
										onClick={() => setPosFilter(pos)}
										className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
											posFilter === pos
												? 'glass-button-primary text-white'
												: 'text-slate-300 hover:text-white'
										}`}
									>
										{pos}
									</button>
								))}
							</div>

							{/* Signal focus */}
							<div className="glass-pill rounded-full p-1 inline-flex flex-wrap items-center gap-1">
								{(
									[
										{ id: 'all', label: 'All Targets' },
										{ id: 'buy-low', label: 'Buy-Low Dip' },
										{ id: 'playoff-gem', label: 'Playoff Gems' },
										{ id: 'sellers', label: 'Non-Playoff Sellers' },
									] as const
								).map((opt) => (
									<button
										key={opt.id}
										type="button"
										onClick={() => setSignalFilter(opt.id)}
										className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
											signalFilter === opt.id
												? 'glass-button-primary text-white'
												: 'text-slate-300 hover:text-white'
										}`}
									>
										{opt.label}
									</button>
								))}
							</div>

							<button
								type="button"
								onClick={() => setOnlyTopSchedule((v) => !v)}
								className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
									onlyTopSchedule
										? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
										: 'glass-button text-slate-300'
								}`}
							>
								A+ / A Schedule Only
							</button>

							<button
								type="button"
								onClick={() => setOnlyBargainKeepers((v) => !v)}
								className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
									onlyBargainKeepers
										? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
										: 'glass-button text-slate-300'
								}`}
							>
								Bargain Keeper (≤ $12)
							</button>
						</div>

						<div className="flex flex-wrap items-center gap-2.5">
							<div className="relative flex-1 min-w-[200px]">
								<FontAwesomeIcon
									icon={faMagnifyingGlass}
									className="h-3.5 w-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
								/>
								<input
									type="text"
									value={searchQuery}
									onChange={(e) => setSearchQuery(e.target.value)}
									placeholder="Search player, NHL team, or fantasy owner..."
									className="glass-input w-full h-9 rounded-full pl-9 pr-4 text-xs sm:text-sm text-white placeholder:text-slate-400"
								/>
							</div>

							<select
								value={ownerTeamFilter}
								onChange={(e) => setOwnerTeamFilter(e.target.value)}
								className="glass-input h-9 rounded-full px-3.5 text-xs text-white"
								aria-label="Filter by Fantasy Owner"
							>
								<option value="ALL" className="bg-slate-900">
									All Rival Teams ({ownerTeamOptions.length})
								</option>
								{ownerTeamOptions.map((t) => (
									<option key={t.id} value={String(t.id)} className="bg-slate-900">
										#{t.seed} {t.name} {t.out ? '(Seller)' : ''}
									</option>
								))}
							</select>

							<select
								value={targetSort}
								onChange={(e) => setTargetSort(e.target.value as typeof targetSort)}
								className="glass-input h-9 rounded-full px-3.5 text-xs text-white"
								aria-label="Sort Trade Targets"
							>
								<option value="score" className="bg-slate-900">
									Sort: Best Trade Target
								</option>
								<option value="playoffFP" className="bg-slate-900">
									Sort: Proj Playoff FP
								</option>
								<option value="playoffGP" className="bg-slate-900">
									Sort: Total Playoff GP
								</option>
								<option value="projPerGame" className="bg-slate-900">
									Sort: Proj FP / Game
								</option>
							</select>
						</div>
					</div>

					<div className="glass-panel rounded-2xl overflow-hidden">
						<div className="overflow-x-auto">
							<table className="min-w-full divide-y divide-white/10 text-sm">
								<thead className="bg-white/[0.04] text-slate-400 text-[11px] uppercase tracking-wider">
									<tr>
										<th className="px-3.5 py-3 text-left">Player</th>
										<th className="px-3.5 py-3 text-left">Owner</th>
										<th className="px-3.5 py-3 text-center">Playoff Sched</th>
										<th className="px-3.5 py-3 text-center">Grade</th>
										<th className="px-3.5 py-3 text-right hidden md:table-cell">Proj / G</th>
										<th className="px-3.5 py-3 text-right">Playoff FP</th>
										<th className="px-3.5 py-3 text-left">Trade Signal &amp; Edge</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-white/[0.07]">
									{filteredTargets.slice(0, 60).map((p) => (
										<tr key={p.espnPlayerId} className="hover:bg-white/[0.05] transition-colors">
											<td className="px-3.5 py-3">
												<div className="flex items-center gap-3">
													{p.headshot ? (
														<PlayerHeadshot
															width={36}
															height={36}
															imageUrl={p.headshot}
															className="shrink-0 ring-1 ring-white/15 bg-slate-900/80"
														/>
													) : (
														<div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-xs text-slate-300 shrink-0">
															{p.defaultPosition}
														</div>
													)}
													<div className="min-w-0">
														<div className="flex items-center gap-1.5 flex-wrap">
															<span className="font-semibold text-white truncate">
																{p.fullName}
															</span>
															{p.injuryStatus !== 'ACTIVE' && (
																<span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-400/30 uppercase">
																	{p.injuryStatus === 'DAY_TO_DAY'
																		? 'DTD'
																		: p.injuryStatus === 'INJURY_RESERVE'
																			? 'IR'
																			: p.injuryStatus.slice(0, 4)}
																</span>
															)}
														</div>
														<div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
															<NHLTeamLogo
																imageUrl={p.teamLogo}
																width={15}
																height={15}
																alt={p.teamAbbrev}
															/>
															<span>{p.teamAbbrev}</span>
															<span>•</span>
															<span>{p.defaultPosition}</span>
															{p.keeperValue ? (
																<>
																	<span>•</span>
																	<span
																		className={
																			p.keeperValue <= 12
																				? 'text-emerald-300 font-semibold'
																				: 'text-slate-300'
																		}
																	>
																		${p.keeperValue}
																	</span>
																</>
															) : null}
														</div>
													</div>
												</div>
											</td>
											<td className="px-3.5 py-3">
												<div className="text-xs font-semibold text-slate-100">
													{p.ownerTeamName}
												</div>
												<div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-400">
													<span>
														#{p.ownerPlayoffSeed} ({p.ownerRecord})
													</span>
													{p.isOwnerOutOfPlayoffs && (
														<span className="text-[10px] font-bold uppercase px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
															Seller
														</span>
													)}
												</div>
											</td>
											<td className="px-3.5 py-3 text-center">
												<div className="font-bold text-white text-sm">
													{p.totalPlayoffGames} GP
												</div>
												<div className="flex items-center justify-center gap-1 mt-0.5 text-[10px] text-slate-400">
													{data.rounds.map((r) => (
														<span
															key={r.roundNumber}
															className="px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300"
														>
															R{r.roundNumber}: {p.gamesByRound[r.roundNumber] ?? 0}
														</span>
													))}
												</div>
											</td>
											<td className="px-3.5 py-3 text-center">
												<GradeBadge grade={p.scheduleGrade} />
											</td>
											<td className="px-3.5 py-3 text-right text-slate-200 hidden md:table-cell">
												<div>{p.projectedPerGame.toFixed(2)}</div>
												{p.shootingPct !== null && p.shotsPerGame !== null && (
													<div className="text-[10px] text-slate-400">
														{p.shootingPct}% S% • {p.shotsPerGame} SOG
													</div>
												)}
											</td>
											<td className="px-3.5 py-3 text-right">
												<div className="text-base font-bold text-sky-300">
													{p.projectedPlayoffPoints.toFixed(1)}
												</div>
												{p.positionGroup === 'G' && (
													<div className="text-[10px] text-slate-400">
														~{p.playoffExpectedGames} starts
														{p.playoffBackToBacks > 0
															? ` • ${p.playoffBackToBacks} B2B`
															: ''}
													</div>
												)}
											</td>
											<td className="px-3.5 py-3">
												<div className="flex flex-col gap-1">
													<div>
														<SignalBadge signal={p.signal} />
													</div>
													<div className="flex flex-wrap gap-1">
														{p.signalReasons.map((reason, idx) => (
															<span
																key={idx}
																className="text-[11px] text-slate-300 bg-white/[0.05] border border-white/10 rounded-full px-2 py-0.5"
															>
																{reason}
															</span>
														))}
													</div>
												</div>
											</td>
										</tr>
									))}
									{filteredTargets.length === 0 && (
										<tr>
											<td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400">
												No rival players match the current filters. Try relaxing one of the
												pills above.
											</td>
										</tr>
									)}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}

			{/* SUB-VIEW 2: MY ROSTER PLAYOFF GRADE */}
			{subView === 'my-roster' && (
				<div className="space-y-4">
					<div className="flex flex-wrap items-center justify-between gap-2 px-1">
						<div className="text-xs text-slate-400">
							Evaluating <span className="text-white font-semibold">{data.myTeamName}</span> across all{' '}
							{data.weeks.length} playoff weeks — spot playoff holds vs. sell-high / light-schedule flips.
						</div>
						<select
							value={myRosterSort}
							onChange={(e) => setMyRosterSort(e.target.value as typeof myRosterSort)}
							className="glass-input h-9 rounded-full px-3.5 text-xs text-white"
							aria-label="Sort My Roster Playoff Outlook"
						>
							<option value="playoffFP" className="bg-slate-900">
								Sort: Proj Playoff FP
							</option>
							<option value="playoffGP" className="bg-slate-900">
								Sort: Most Playoff GP
							</option>
							<option value="sellFirst" className="bg-slate-900">
								Sort: Sell / Fade Alerts First
							</option>
						</select>
					</div>

					<div className="glass-panel rounded-2xl overflow-hidden">
						<div className="overflow-x-auto">
							<table className="min-w-full divide-y divide-white/10 text-sm">
								<thead className="bg-white/[0.04] text-slate-400 text-[11px] uppercase tracking-wider">
									<tr>
										<th className="px-3.5 py-3 text-left">Player</th>
										{data.weeks.map((w) => (
											<th key={w.id} className="px-2.5 py-3 text-center">
												<div>{w.shortLabel}</div>
												<div className="text-[9px] font-normal text-slate-500">
													{formatShortDate(w.startDateStr)}
												</div>
											</th>
										))}
										<th className="px-3 py-3 text-center">Total</th>
										<th className="px-3 py-3 text-center">Grade</th>
										<th className="px-3.5 py-3 text-right">Playoff FP</th>
										<th className="px-3.5 py-3 text-left">Outlook</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-white/[0.07]">
									{sortedMyRoster.map((p) => (
										<tr key={p.espnPlayerId} className="hover:bg-white/[0.05] transition-colors">
											<td className="px-3.5 py-3">
												<div className="flex items-center gap-3">
													{p.headshot ? (
														<PlayerHeadshot
															width={36}
															height={36}
															imageUrl={p.headshot}
															className="shrink-0 ring-1 ring-white/15 bg-slate-900/80"
														/>
													) : (
														<div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-xs text-slate-300 shrink-0">
															{p.defaultPosition}
														</div>
													)}
													<div className="min-w-0">
														<div className="flex items-center gap-1.5">
															<span className="font-semibold text-white truncate">
																{p.fullName}
															</span>
															<span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-slate-300">
																{p.slotLabel}
															</span>
														</div>
														<div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
															<NHLTeamLogo
																imageUrl={p.teamLogo}
																width={15}
																height={15}
																alt={p.teamAbbrev}
															/>
															<span>{p.teamAbbrev}</span>
															<span>•</span>
															<span>{p.defaultPosition}</span>
															{p.keeperValue ? (
																<>
																	<span>•</span>
																	<span>${p.keeperValue}</span>
																</>
															) : null}
														</div>
													</div>
												</div>
											</td>
											{data.weeks.map((w) => (
												<td key={w.id} className="px-2.5 py-3 text-center">
													<WeekCell games={p.gamesByWeek[w.id] ?? 0} />
												</td>
											))}
											<td className="px-3 py-3 text-center font-bold text-white">
												{p.totalPlayoffGames}
												{p.positionGroup === 'G' && p.playoffBackToBacks > 0 && (
													<div
														className="text-[10px] text-amber-300 font-semibold flex items-center justify-center gap-0.5 mt-0.5"
														title={`${p.playoffBackToBacks} back-to-back sets during playoffs`}
													>
														<FontAwesomeIcon icon={faBolt} className="h-2.5 w-2.5" />
														{p.playoffBackToBacks} B2B
													</div>
												)}
											</td>
											<td className="px-3 py-3 text-center">
												<GradeBadge grade={p.scheduleGrade} />
											</td>
											<td className="px-3.5 py-3 text-right">
												<div className="text-base font-bold text-sky-300">
													{p.projectedPlayoffPoints.toFixed(1)}
												</div>
												<div className="text-[10px] text-slate-400">
													{p.projectedPerGame.toFixed(2)} / G
												</div>
											</td>
											<td className="px-3.5 py-3">
												<div className="flex flex-col gap-1">
													<div>
														<SignalBadge signal={p.signal} isMyRoster />
													</div>
													<div className="flex flex-wrap gap-1">
														{p.signalReasons.map((r, i) => (
															<span
																key={i}
																className="text-[11px] text-slate-300 bg-white/[0.05] border border-white/10 rounded-full px-2 py-0.5"
															>
																{r}
															</span>
														))}
													</div>
												</div>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}

			{/* SUB-VIEW 3: 32-TEAM PLAYOFF SCHEDULE HEATMAP */}
			{subView === 'heatmap' && (
				<div className="space-y-4">
					<div className="flex flex-wrap items-center justify-between gap-2 px-1">
						<div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
							<span>Weekly GP legend:</span>
							<span className="px-2 py-0.5 rounded bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 font-bold">
								4+ GP
							</span>
							<span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-200 border border-sky-400/25 font-semibold">
								3 GP
							</span>
							<span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-400/25">
								2 GP
							</span>
							<span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-400/35">
								0–1 GP
							</span>
						</div>

						<select
							value={heatmapSort}
							onChange={(e) => setHeatmapSort(e.target.value as typeof heatmapSort)}
							className="glass-input h-9 rounded-full px-3.5 text-xs text-white"
							aria-label="Sort 32-Team Heatmap"
						>
							<option value="total" className="bg-slate-900">
								Sort: Total Playoff GP
							</option>
							<option value="r1" className="bg-slate-900">
								Sort: Round 1 (Semis) GP
							</option>
							<option value="r2" className="bg-slate-900">
								Sort: Final Round (Champ) GP
							</option>
							<option value="myRoster" className="bg-slate-900">
								Sort: My Roster Teams First
							</option>
						</select>
					</div>

					<div className="glass-panel rounded-2xl overflow-hidden">
						<div className="overflow-x-auto">
							<table className="min-w-full divide-y divide-white/10 text-sm">
								<thead className="bg-white/[0.04] text-slate-400 text-[11px] uppercase tracking-wider">
									<tr>
										<th className="px-3.5 py-3 text-left">NHL Team</th>
										{data.weeks.map((w) => (
											<th key={w.id} className="px-2.5 py-3 text-center">
												<div>{w.shortLabel}</div>
												<div className="text-[9px] font-normal text-slate-500">
													{formatShortDate(w.startDateStr)}
												</div>
											</th>
										))}
										{data.rounds.map((r) => (
											<th key={r.roundNumber} className="px-2.5 py-3 text-center hidden md:table-cell">
												R{r.roundNumber} Tot
											</th>
										))}
										<th className="px-3 py-3 text-center">Total</th>
										<th className="px-3 py-3 text-center hidden sm:table-cell">B2B</th>
										<th className="px-3 py-3 text-center">Grade</th>
										<th className="px-3.5 py-3 text-left">On {data.myTeamName}</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-white/[0.07]">
									{sortedHeatmap.map((team) => {
										const owned = myPlayersByNHLTeam.get(team.teamAbbrev) ?? []
										return (
											<tr
												key={team.teamAbbrev}
												className={`transition-colors ${
													owned.length > 0
														? 'bg-sky-500/[0.07] hover:bg-sky-500/[0.12]'
														: 'hover:bg-white/[0.05]'
												}`}
											>
												<td className="px-3.5 py-2.5">
													<div className="flex items-center gap-2.5">
														<NHLTeamLogo
															imageUrl={team.teamLogo}
															width={24}
															height={24}
															alt={team.teamAbbrev}
														/>
														<span className="font-bold text-white">{team.teamAbbrev}</span>
													</div>
												</td>
												{data.weeks.map((w) => (
													<td key={w.id} className="px-2.5 py-2.5 text-center">
														<WeekCell games={team.gamesByWeek[w.id] ?? 0} />
													</td>
												))}
												{data.rounds.map((r) => (
													<td
														key={r.roundNumber}
														className="px-2.5 py-2.5 text-center font-semibold text-slate-200 hidden md:table-cell"
													>
														{team.gamesByRound[r.roundNumber] ?? 0}
													</td>
												))}
												<td className="px-3 py-2.5 text-center font-extrabold text-white">
													{team.totalPlayoffGames}
												</td>
												<td className="px-3 py-2.5 text-center text-xs text-slate-300 hidden sm:table-cell">
													{team.backToBackCount > 0 ? (
														<span
															className={
																team.backToBackCount >= 3
																	? 'text-amber-300 font-semibold'
																	: 'text-slate-300'
															}
														>
															{team.backToBackCount}
														</span>
													) : (
														'0'
													)}
												</td>
												<td className="px-3 py-2.5 text-center">
													<GradeBadge grade={team.grade} />
												</td>
												<td className="px-3.5 py-2.5">
													{owned.length > 0 ? (
														<div className="flex flex-wrap gap-1">
															{owned.map((p) => (
																<span
																	key={p.espnPlayerId}
																	className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/30"
																>
																	{p.fullName}
																</span>
															))}
														</div>
													) : (
														<span className="text-xs text-slate-500">—</span>
													)}
												</td>
											</tr>
										)
									})}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}
		</div>
	)
}
