import { GoalieSeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'
import { RoundingService } from '@/app/utils/rounding-util'
import React from 'react'

interface GoalieProjectedWeeklyTotalsProps {
	stats: GoalieSeasonTotals
}

function GoalieProjectedWeeklyTotals({ stats }: GoalieProjectedWeeklyTotalsProps) {
	const savePct =
		stats.saves + stats.goalsAgainst > 0
			? RoundingService.roundToDecimal(stats.saves / (stats.saves + stats.goalsAgainst), 3)
			: '0.000'
	const gaa =
		stats.gamesPlayed > 0 ? RoundingService.roundToDecimal(stats.goalsAgainst / stats.gamesPlayed, 2) : '0.00'

	const items = [
		{ label: 'Starts', value: stats.gamesPlayed },
		{ label: 'W', value: stats.wins },
		{ label: 'L', value: stats.losses },
		{ label: 'OT', value: stats.otLosses },
		{ label: 'SO', value: stats.shutOuts },
		{ label: 'Saves', value: stats.saves },
		{ label: 'SV%', value: savePct },
		{ label: 'GA', value: stats.goalsAgainst },
		{ label: 'GAA', value: gaa },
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

export default React.memo(GoalieProjectedWeeklyTotals)
