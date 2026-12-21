import { GoalieSeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'
import { RoundingService } from '@/app/utils/rounding-util'

interface GoalieCondensedStatsTableProps {
	stats: GoalieSeasonTotals
}

export default function GoalieCondensedStatsTable({ stats }: GoalieCondensedStatsTableProps) {
	const items = [
		{ label: 'GP', value: stats.gamesPlayed },
		{ label: 'W', value: stats.wins },
		{ label: 'L', value: stats.losses },
		{ label: 'OT', value: stats.otLosses },
		{ label: 'SA', value: stats.saves + stats.goalsAgainst },
		{ label: 'GA', value: stats.goalsAgainst },
		{ label: 'SV%', value: RoundingService.roundToDecimal(stats.savePctg, 3) },
	]

	return (
		<div className="mt-2.5 rounded-xl overflow-hidden border border-white/10">
			<table className="min-w-full divide-y divide-white/10 text-center">
				<thead className="bg-white/[0.04]">
					<tr>
						{items.map((item) => (
							<th
								key={item.label}
								className="px-1.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400"
							>
								{item.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					<tr className="bg-white/[0.02]">
						{items.map((item) => (
							<td key={item.label} className="px-1.5 py-2 text-xs font-medium text-white">
								{item.value}
							</td>
						))}
					</tr>
				</tbody>
			</table>
		</div>
	)
}
