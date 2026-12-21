import { SkaterProfile } from '@/app/lib/api/external/nhl/nhl-player.types'
import { RoundingService } from '@/app/utils/rounding-util'
import React from 'react'

interface FullStatsTableProps {
	player: SkaterProfile
	condense?: boolean
}

function SkaterCareerStatsTable({ player, condense }: FullStatsTableProps) {
	const sub = player?.featuredStats?.regularSeason?.subSeason
	if (!sub) {
		return <div className="text-sm text-slate-400 mt-2">No current season stats available.</div>
	}

	const items = [
		{ label: 'GP', value: sub.gamesPlayed },
		{ label: 'G', value: sub.goals },
		{ label: 'A', value: sub.assists },
		{ label: 'P', value: sub.points },
		{ label: '+/-', value: sub.plusMinus > 0 ? `+${sub.plusMinus}` : sub.plusMinus },
		{ label: 'PIM', value: sub.pim },
		{ label: 'SOG', value: sub.shots },
		{ label: 'PPG', value: sub.powerPlayGoals },
		{ label: 'PPP', value: sub.powerPlayPoints },
		{ label: 'S%', value: RoundingService.roundToDecimal(sub.shootingPctg, 3) },
		{ label: 'SHG', value: sub.shorthandedGoals },
		{ label: 'SHP', value: sub.shorthandedPoints },
	]

	const padClass = condense ? 'px-2.5 py-2.5' : 'px-4 py-3'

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
									className={`${padClass} text-left text-xs font-semibold uppercase tracking-wider text-slate-400`}
								>
									{item.label}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						<tr className="bg-white/[0.02]">
							{items.map((item) => (
								<td key={item.label} className={`${padClass} text-sm font-medium text-white`}>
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

export default React.memo(SkaterCareerStatsTable)
