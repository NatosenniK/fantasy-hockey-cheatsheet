'use client'

import { useState } from 'react'
import { GameLogs } from '@/app/lib/api/external/nhl/nhl-player.types'
import { DateService } from '@/app/utils/date.util'
import RecentGameStatTable from './skater/recent-game-stats.table'
import GoalieRecentGameStatTable from './goalie/goalie-recent-game-stats-table'

type LogWindow = 5 | 10 | 0

const WINDOW_OPTIONS: Array<{ value: LogWindow; label: string }> = [
	{ value: 5, label: 'Last 5' },
	{ value: 10, label: 'Last 10' },
	{ value: 0, label: 'Full Season' },
]

export default function RecentGameLogs({
	allLogs,
	isGoalie,
	columns = 5,
}: {
	allLogs: GameLogs
	isGoalie: boolean
	columns?: 3 | 5
}) {
	const [logWindow, setLogWindow] = useState<LogWindow>(10)

	const displayedLogs = logWindow === 0 ? allLogs : allLogs.slice(0, logWindow)
	const gridColsClass = columns === 3 ? 'md:grid-cols-3' : 'md:grid-cols-5'

	return (
		<div className="mb-6">
			<div className="flex flex-wrap items-center justify-between gap-2 mb-3">
				<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
					{logWindow === 0
						? `Season Game Log (${displayedLogs.length} GP)`
						: `Last ${displayedLogs.length} Games`}
				</h2>
				{allLogs.length > 5 && (
					<div className="glass-pill flex items-center gap-1 p-1 rounded-full text-xs">
						{WINDOW_OPTIONS.map((opt) => (
							<button
								key={opt.value}
								type="button"
								onClick={() => setLogWindow(opt.value)}
								className={`px-3 py-1 rounded-full transition-all ${
									logWindow === opt.value
										? 'glass-button-primary text-white font-medium'
										: 'text-slate-300 hover:text-white hover:bg-white/10'
								}`}
							>
								{opt.label}
							</button>
						))}
					</div>
				)}
			</div>

			{displayedLogs.length === 0 ? (
				<div className="glass-panel rounded-2xl p-5 text-sm text-slate-300">
					No recent regular-season games found prior to this week.
				</div>
			) : (
				<div className={`grid gap-4 ${gridColsClass}`}>
					{displayedLogs.map((game) => (
						<div key={game.gameId} className="glass-panel rounded-2xl p-3.5 text-sm">
							<div className="flex justify-between items-center text-xs text-slate-400 mb-2">
								<span>{DateService.convertToReadableDate(game.gameDate)}</span>
							</div>
							<div className="whitespace-nowrap py-2 flex justify-center">
								<span className="glass-pill rounded-full px-3 py-0.5 text-xs font-semibold text-white">
									{game.teamAbbrev} {game.homeRoadFlag === 'R' ? 'at' : 'vs.'} {game.opponentAbbrev}
								</span>
							</div>
							<div>
								{isGoalie ? (
									<GoalieRecentGameStatTable stats={game} />
								) : (
									<RecentGameStatTable stats={game} />
								)}
							</div>
						</div>
					))}
				</div>
			)}
		</div>
	)
}
