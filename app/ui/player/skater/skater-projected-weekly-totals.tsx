import { SkaterSeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'
import React from 'react'

interface SkaterProjectedWeeklyTotalsProps {
	stats: SkaterSeasonTotals
}

function SkaterProjectedWeeklyTotals({ stats }: SkaterProjectedWeeklyTotalsProps) {
	const items = [
		{ label: 'GP', value: stats.gamesPlayed },
		{ label: 'G', value: stats.goals },
		{ label: 'A', value: stats.assists },
		{ label: 'P', value: stats.points },
		{ label: '+/-', value: stats.plusMinus > 0 ? `+${stats.plusMinus}` : stats.plusMinus },
		{ label: 'PIM', value: stats.pim },
		{ label: 'PPP', value: stats.powerPlayPoints },
		{ label: 'SHG', value: stats.shorthandedGoals },
		{ label: 'SHA', value: stats.shorthandedAssists },
		{ label: 'SOG', value: stats.shots },
		{ label: 'HIT', value: stats.hits ?? 0 },
		{ label: 'BLK', value: stats.blockedShots ?? 0 },
	]

	return (
		<div className="mt-3 flow-root overflow-x-auto">
			<div className="md:hidden grid grid-cols-3 gap-2">
				{items.map((item) => (
					<div key={item.label} className="glass-card rounded-xl p-2.5 text-center">
						<div className="text-[10px] uppercase tracking-wider text-slate-400">{item.label}</div>
						<div className="text-sm font-semibold text-white mt-0.5">{item.value}</div>
					</div>
				))}
			</div>
			<div className="hidden md:block rounded-xl overflow-hidden border border-white/10">
				<table className="min-w-full divide-y divide-white/10">
					<thead className="bg-white/[0.04]">
						<tr>
							{items.map((item) => (
								<th
									key={item.label}
									className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-400"
								>
									{item.label}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						<tr className="bg-white/[0.02]">
							{items.map((item) => (
								<td key={item.label} className="px-4 py-3 text-sm font-medium text-white">
									{item.value}
								</td>
							))}
						</tr>
					</tbody>
				</table>
			</div>
		</div>
	)
}

export default React.memo(SkaterProjectedWeeklyTotals)
