import { SkaterSeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'

interface CondensedStatsTableProps {
	stats: SkaterSeasonTotals
}

export default function CondensedStatsTable({ stats }: CondensedStatsTableProps) {
	const items = [
		{ label: 'GP', value: stats.gamesPlayed },
		{ label: 'G', value: stats.goals },
		{ label: 'A', value: stats.assists },
		{ label: 'P', value: stats.points },
		{ label: '+/-', value: stats.plusMinus > 0 ? `+${stats.plusMinus}` : stats.plusMinus },
		{ label: 'PIM', value: stats.pim },
		{ label: 'S', value: stats.shots },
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
