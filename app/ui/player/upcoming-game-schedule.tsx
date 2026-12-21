import { DateService } from '@/app/utils/date.util'
import React from 'react'
import {
	Games,
	GoalieSeasonTotals,
	PlayerProfile,
	PrevStats,
	SkaterSeasonTotals,
} from '@/app/lib/api/external/nhl/nhl-player.types'
import { GameProjection } from '@/app/lib/types/custom.types'
import { mergeFranchiseStats } from '@/app/lib/config'
import NHLTeamLogo from '../visuals/team-logo'
import CondensedStatsTable from './skater/condensed-stats-table'
import GoalieCondensedStatsTable from './goalie/goalie-condensed-stats-table'

function UpcomingGameSchedule({
	games,
	prevStats,
	playerProfile,
	gameProjections = [],
	singleColumn = false,
}: {
	games: Games
	prevStats: PrevStats
	playerProfile: PlayerProfile
	gameProjections?: GameProjection[]
	singleColumn?: boolean
}) {
	const isGoalie = playerProfile.position === 'G'
	const projectionByGameId = new Map(gameProjections.map((gp) => [gp.gameId, gp]))

	const gridColsClass = singleColumn
		? 'grid-cols-1'
		: games.length >= 4
			? 'lg:grid-cols-4'
			: games.length === 3
				? 'lg:grid-cols-3'
				: games.length === 2
					? 'lg:grid-cols-2'
					: 'lg:grid-cols-1'

	return (
		<>
			<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-3">
				Upcoming Schedule
			</h2>
			{games.length === 0 ? (
				<div className="glass-panel rounded-2xl p-5 text-sm text-slate-300 mb-6">
					No games scheduled for {playerProfile.currentTeamAbbrev} this week.
				</div>
			) : (
				<div className={`grid gap-4 mb-7 md:grid-cols-1 ${gridColsClass}`}>
					{games.map((game) => {
						const opponent =
							game.homeTeam.abbrev === playerProfile.currentTeamAbbrev ? game.awayTeam : game.homeTeam
						const opponentStats = mergeFranchiseStats(prevStats, opponent.abbrev, isGoalie)
						const opponentLabel =
							opponent.abbrev === 'UTA'
								? `${opponent.commonName.default} / Arizona Coyotes`
								: opponent.commonName.default
						const gameProj = projectionByGameId.get(String(game.id))
						const pctDelta = gameProj ? Math.round((gameProj.matchupMultiplier - 1) * 100) : 0

						return (
							<div key={game.id} className="glass-panel rounded-2xl p-4 text-sm flex flex-col">
								<div className="flex justify-between items-center mb-3 gap-2">
									<div className="text-xs font-medium text-slate-300">
										{DateService.convertToReadableDateFromUTC(game.startTimeUTC)}
									</div>
									{gameProj && (
										<span
											className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
												gameProj.matchupRating === 'Favorable'
													? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
													: gameProj.matchupRating === 'Tough'
														? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
														: 'bg-white/[0.06] text-slate-300 border-white/10'
											}`}
										>
											{gameProj.matchupRating}{' '}
											{pctDelta > 0 ? `+${pctDelta}%` : pctDelta < 0 ? `${pctDelta}%` : ''}
										</span>
									)}
								</div>

								{gameProj && (
									<div className="glass-card rounded-xl px-3.5 py-2.5 mb-3 flex items-center justify-between">
										<div>
											<div className="text-[11px] uppercase tracking-wider text-slate-400">
												{isGoalie ? 'Projected (if starting)' : 'Projected Points'}
											</div>
											<div className="text-xs text-slate-300 mt-0.5">{gameProj.matchupNote}</div>
										</div>
										<div className="text-xl font-bold text-sky-300 shrink-0 ml-2">
											{gameProj.projectedPoints.toFixed(2)}
											<span className="text-xs font-normal text-slate-400 ml-1">FP</span>
										</div>
									</div>
								)}

								<div className="whitespace-nowrap px-2 py-2 mb-3 flex justify-between items-center">
									<div className="flex flex-col items-start">
										<NHLTeamLogo
											imageUrl={game.awayTeam.logo}
											width={44}
											height={44}
											alt={game.awayTeam.commonName.default}
											className="mb-1.5"
										/>
										<div className="font-medium text-white">{game.awayTeam.commonName.default}</div>
									</div>
									<div className="glass-pill px-2.5 py-0.5 rounded-full text-xs text-slate-400">at</div>
									<div className="flex flex-col items-end">
										<NHLTeamLogo
											imageUrl={game.homeTeam.logo}
											width={44}
											height={44}
											alt={game.homeTeam.commonName.default}
											className="mb-1.5"
										/>
										<div className="font-medium text-white">{game.homeTeam.commonName.default}</div>
									</div>
								</div>

								<div className="pt-2 border-t border-white/10">
									<h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
										Career vs {opponentLabel}
									</h3>
									<div>
										{opponentStats ? (
											isGoalie ? (
												<GoalieCondensedStatsTable stats={opponentStats as GoalieSeasonTotals} />
											) : (
												<CondensedStatsTable stats={opponentStats as SkaterSeasonTotals} />
											)
										) : (
											<p className="text-xs text-slate-400 mt-2">
												No career stats available vs {opponent.commonName.default}.
											</p>
										)}
									</div>
								</div>
							</div>
						)
					})}
				</div>
			)}
		</>
	)
}

export default React.memo(UpcomingGameSchedule)
