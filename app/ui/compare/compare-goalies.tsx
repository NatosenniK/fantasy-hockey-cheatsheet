'use client'

import { GoalieSeasonTotals, GoalieProfile } from '@/app/lib/api/external/nhl/nhl-player.types'
import GoalieProjectedWeeklyTotals from '../player/goalie/goalie-projected-weekly-totals'
import GoalieCareerStatsTable from '../player/goalie/goalie-career-stats-table'
import { PlayerCard } from '../player/player-card'
import UpcomingGameSchedule from '../player/upcoming-game-schedule'
import RecentGameLogs from '../player/recent-game-logs'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'
import { useFantasyOutlook } from '@/app/hooks/use-fantasy-outlook'

export default function CompareGoalies({
	player,
	suggestedStart,
	goalieStartsOverride,
	onGoalieStartsOverrideChange,
}: {
	player: SelectedPlayerDetails
	suggestedStart?: boolean
	goalieStartsOverride?: number | null
	onGoalieStartsOverrideChange?: (starts: number | null) => void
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
					goalieStartsOverride={goalieStartsOverride}
					onGoalieStartsOverrideChange={onGoalieStartsOverrideChange}
				/>

				<div className="glass-panel rounded-2xl p-4 mb-6">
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
					singleColumn={true}
				/>

				<RecentGameLogs allLogs={player.allCurrentSeasonLogs} isGoalie={true} columns={3} />

				<div className="glass-panel rounded-2xl p-4">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-1">
						Career Regular Season Stats
					</h2>
					<GoalieCareerStatsTable player={player.playerProfile as GoalieProfile} />
				</div>
			</div>
		</div>
	)
}
