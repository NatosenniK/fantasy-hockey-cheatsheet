'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import Search from '../search/search'
import FullSkaterProjection from './skater/skater-stats'
import FullGoalieProjection from './goalie/goalie-stats'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'
import { recalculatePlayerProjection, useScoring } from '@/app/context/scoring-context'
import { IceEdgeCrest } from '../visuals/site-logo'

export default function SearchWithPlayer() {
	const { scoring } = useScoring()
	const [selectedPlayer, setSelectedPlayer] = useState<SelectedPlayerDetails | null>(null)
	const [goalieStartsOverride, setGoalieStartsOverride] = useState<number | null>(null)

	const handlePlayerSelection = (player: SelectedPlayerDetails | null) => {
		setSelectedPlayer(player)
		setGoalieStartsOverride(null)
	}

	const activePlayer = useMemo(() => {
		if (!selectedPlayer) return null
		return recalculatePlayerProjection(selectedPlayer, scoring, goalieStartsOverride)
	}, [selectedPlayer, scoring, goalieStartsOverride])

	return (
		<div>
			<div className="glass-panel rounded-3xl p-5 sm:p-6">
				<Search placeholder="Search any NHL skater or goalie (e.g. Nathan MacKinnon)..." onPlayerSelection={handlePlayerSelection} />
			</div>

			{!activePlayer && (
				<div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4">
					<Link
						href="/my-team"
						className="glass-panel rounded-3xl p-6 group hover:border-sky-400/40 transition-all duration-200 flex flex-col justify-between"
					>
						<div>
							<div className="flex items-center gap-2.5 mb-3">
								<IceEdgeCrest className="w-7 h-7" />
								<span className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300">
									ESPN Sync
								</span>
							</div>
							<h2 className="text-lg font-bold text-white group-hover:text-sky-200 transition-colors">
								My Team &amp; Matchup
							</h2>
							<p className="text-sm text-slate-400 mt-1.5">
								Live weekly matchup scoreboard, expected games played, start/sit alerts, and league
								standings.
							</p>
						</div>
						<div className="text-xs font-semibold text-sky-300 mt-4">Open My Team →</div>
					</Link>

					<Link
						href="/compare"
						className="glass-panel rounded-3xl p-6 group hover:border-sky-400/40 transition-all duration-200 flex flex-col justify-between"
					>
						<div>
							<div className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300 mb-3">
								Start / Sit
							</div>
							<h2 className="text-lg font-bold text-white group-hover:text-sky-200 transition-colors">
								Compare Players
							</h2>
							<p className="text-sm text-slate-400 mt-1.5">
								Put any two skaters or goalies side-by-side to compare weekly schedules, matchup
								ratings, and projected totals.
							</p>
						</div>
						<div className="text-xs font-semibold text-sky-300 mt-4">Compare Players →</div>
					</Link>

					<Link
						href="/trade-analyzer"
						className="glass-panel rounded-3xl p-6 group hover:border-sky-400/40 transition-all duration-200 flex flex-col justify-between"
					>
						<div>
							<div className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo-300 mb-3">
								Roster Value
							</div>
							<h2 className="text-lg font-bold text-white group-hover:text-sky-200 transition-colors">
								Trade Analyzer
							</h2>
							<p className="text-sm text-slate-400 mt-1.5">
								Build multi-player trades and evaluate net season fantasy points and FP/G under your
								exact league scoring.
							</p>
						</div>
						<div className="text-xs font-semibold text-sky-300 mt-4">Analyze a Trade →</div>
					</Link>
				</div>
			)}

			{activePlayer && (
				<div className="mt-6">
					{activePlayer.playerProfile.position === 'G' ? (
						<FullGoalieProjection
							player={activePlayer}
							goalieStartsOverride={goalieStartsOverride}
							onGoalieStartsOverrideChange={setGoalieStartsOverride}
						/>
					) : (
						<FullSkaterProjection player={activePlayer} />
					)}
				</div>
			)}
		</div>
	)
}
