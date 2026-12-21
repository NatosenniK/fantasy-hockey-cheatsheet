'use client'

import SkaterCareerStatsTable from '../player/skater/skater-career-stats-table'
import SkaterProjectedWeeklyTotals from '../player/skater/skater-projected-weekly-totals'
import { SkaterProfile, SkaterSeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'
import { PlayerCard } from '../player/player-card'
import UpcomingGameSchedule from '../player/upcoming-game-schedule'
import RecentGameLogs from '../player/recent-game-logs'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'
import { useFantasyOutlook } from '@/app/hooks/use-fantasy-outlook'

export default function CompareSkaters({
	player,
	suggestedStart,
}: {
	player: SelectedPlayerDetails
	suggestedStart?: boolean
}) {
	const { fantasyOutlook, fantasyOutlookError } = useFantasyOutlook(player)

	if (!player) {
		return <div>Loading...</div>
	}

	return (
		<div className="mt-5 flow-root">
			<div className="inline-block w-full max-w-full align-middle">
				<PlayerCard
					player={player}
					fantasyOutlook={fantasyOutlook}
					fantasyOutlookError={fantasyOutlookError}
					compare={true}
					suggestedStart={suggestedStart}
				/>

				<div className="glass-panel rounded-2xl p-4 mb-6">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-1">
						Projected Weekly Statline
					</h2>
					<SkaterProjectedWeeklyTotals stats={player.weekProjections as SkaterSeasonTotals} />
				</div>

				<UpcomingGameSchedule
					games={player.games}
					prevStats={player.prevStats}
					playerProfile={player.playerProfile}
					gameProjections={player.gameProjections}
					singleColumn={true}
				/>

				<RecentGameLogs allLogs={player.allCurrentSeasonLogs} isGoalie={false} columns={3} />

				<div className="glass-panel rounded-2xl p-4">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-1">
						Current Season Stats
					</h2>
					<SkaterCareerStatsTable player={player.playerProfile as SkaterProfile} />
				</div>
			</div>
		</div>
	)
}
