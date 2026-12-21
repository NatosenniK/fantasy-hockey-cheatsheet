'use client'

import { playerPosition } from '@/app/utils/position.utl'
import { PlayerHeadshot } from '../visuals/headshot'
import NHLTeamLogo from '../visuals/team-logo'
import { GoalieProfile, SkaterProfile } from '@/app/lib/api/external/nhl/nhl-player.types'
import { TradeDetails } from '@/app/lib/types/custom.types'
import GoalieCareerStatsTable from '../player/goalie/goalie-career-stats-table'
import SkaterCareerStatsTable from '../player/skater/skater-career-stats-table'
import { calculateSeasonFantasyPoints } from '@/app/lib/config'
import { useScoring } from '@/app/context/scoring-context'

export function TradePlayerCard({ details, onRemove }: { details: TradeDetails; onRemove?: () => void }) {
	const { scoring } = useScoring()
	const { playerProfile: player, realtimeStats } = details
	const fantasySummary = calculateSeasonFantasyPoints(player, scoring, realtimeStats)

	return (
		<div className="mb-5 overflow-hidden">
			<div className="glass-panel rounded-3xl p-5 w-full flex flex-col items-center relative">
				{onRemove && (
					<button
						type="button"
						onClick={onRemove}
						className="glass-button absolute top-4 right-4 text-xs px-3 py-1 rounded-full text-slate-300 hover:text-rose-200 hover:border-rose-400/40"
						aria-label={`Remove ${player.firstName.default} ${player.lastName.default}`}
					>
						Remove
					</button>
				)}
				<div className="flex flex-col items-center">
					<PlayerHeadshot
						width={112}
						height={112}
						imageUrl={player.headshot}
						className="ring-2 ring-sky-400/30 bg-slate-900/70"
					/>
					<h2 className="text-lg font-bold tracking-tight mt-3 text-white">
						{player.firstName.default} {player.lastName.default}
					</h2>
					<div className="glass-pill rounded-full px-3 py-1 flex items-center mt-1.5 gap-2 text-xs">
						<NHLTeamLogo
							imageUrl={player.teamLogo}
							width={20}
							height={20}
							alt={`${player.currentTeamAbbrev}`}
						/>
						<span className="text-slate-300">#{player.sweaterNumber}</span>
						<span className="text-slate-500">•</span>
						<span className="text-sky-300 font-semibold">{playerPosition(player.position)}</span>
					</div>
					<div className="text-sm text-sky-300 mt-2.5 font-semibold">
						Season Value: {fantasySummary.totalPoints.toFixed(1)} FP ({fantasySummary.pointsPerGame.toFixed(2)}{' '}
						FP/G)
					</div>
					{realtimeStats && realtimeStats.gamesPlayed > 0 && (
						<div className="text-xs text-slate-400 mt-0.5">
							{realtimeStats.hits} HIT • {realtimeStats.blockedShots} BLK this season
						</div>
					)}
				</div>

				<div className="flex w-full mt-3">
					{player.position === 'G' ? (
						<GoalieCareerStatsTable player={player as GoalieProfile} />
					) : (
						<SkaterCareerStatsTable player={player as SkaterProfile} condense={true} />
					)}
				</div>
			</div>
		</div>
	)
}
