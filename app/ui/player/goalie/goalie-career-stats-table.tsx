import { GoalieProfile } from '@/app/lib/api/external/nhl/nhl-player.types'
import { RoundingService } from '@/app/utils/rounding-util'

interface GoalieCareerStatsTableProps {
	player: GoalieProfile
}

export default function GoalieCareerStatsTable({ player }: GoalieCareerStatsTableProps) {
	const career = player?.careerTotals?.regularSeason
	if (!career) {
		return <div className="text-sm text-slate-400 mt-2">No career stats available.</div>
	}

	const items = [
		{ label: 'GP', value: career.gamesPlayed },
		{ label: 'W', value: career.wins },
		{ label: 'L', value: career.losses },
		{ label: 'OT', value: career.otLosses },
		{ label: 'SV', value: career.shotsAgainst - career.goalsAgainst },
		{ label: 'GAA', value: RoundingService.roundToDecimal(career.goalsAgainstAvg, 2) },
		{ label: 'SV%', value: RoundingService.roundToDecimal(career.savePctg, 3) },
		{ label: 'SO', value: career.shutouts },
		{ label: 'G', value: career.goals },
		{ label: 'A', value: career.assists },
	]

	return (
		<div className="mt-3 flow-root w-full overflow-x-auto">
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
