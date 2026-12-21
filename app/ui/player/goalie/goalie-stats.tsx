'use client'

import { GoalieProfile, GoalieSeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'
import GoalieProjectedWeeklyTotals from './goalie-projected-weekly-totals'
import GoalieCareerStatsTable from './goalie-career-stats-table'
import { PlayerCard } from '../player-card'
import UpcomingGameSchedule from '../upcoming-game-schedule'
import RecentGameLogs from '../recent-game-logs'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'
import { useFantasyOutlook } from '@/app/hooks/use-fantasy-outlook'

export default function FullGoalieProjection({
	player,
	goalieStartsOverride,
	onGoalieStartsOverrideChange,
}: {
	player: SelectedPlayerDetails
	goalieStartsOverride?: number | null
	onGoalieStartsOverrideChange?: (starts: number | null) => void
}) {
	const { fantasyOutlook, fantasyOutlookError } = useFantasyOutlook(player)

	if (!player) {
		return <div>Loading...</div>
	}

	return (
		<div className="mt-5 flow-root">
			<div className="inline-block min-w-full align-middle">
				<PlayerCard
					player={player}
					fantasyOutlook={fantasyOutlook}
					fantasyOutlookError={fantasyOutlookError}
					goalieStartsOverride={goalieStartsOverride}
					onGoalieStartsOverrideChange={onGoalieStartsOverrideChange}
				/>

				<div className="glass-panel rounded-2xl p-4 sm:p-5 mb-7">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-1">
						Projected Weekly Statline
					</h2>
					<GoalieProjectedWeeklyTotals stats={player.weekProjections as GoalieSeasonTotals} />
				</div>

				<UpcomingGameSchedule
					games={player.games}
					prevStats={player.prevStats}
					playerProfile={player.playerProfile}
					gameProjections={player.gameProjections}
				/>

				<div className="glass-panel rounded-2xl p-4 sm:p-5 mb-7">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-1">
						Career Regular Season Stats
					</h2>
					<GoalieCareerStatsTable player={player.playerProfile as GoalieProfile} />
				</div>

				<RecentGameLogs allLogs={player.allCurrentSeasonLogs} isGoalie={true} columns={5} />
			</div>
		</div>
	)
}
