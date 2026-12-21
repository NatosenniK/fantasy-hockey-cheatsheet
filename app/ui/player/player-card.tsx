import { playerPosition } from '@/app/utils/position.utl'
import { PlayerHeadshot } from '../visuals/headshot'
import { FantasyOutlookSkeleton } from '../visuals/skeletons'
import NHLTeamLogo from '../visuals/team-logo'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheckCircle } from '@fortawesome/free-solid-svg-icons'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'
import { FEATURES } from '@/app/lib/config'

export function PlayerCard({
	player,
	fantasyOutlook,
	fantasyOutlookError,
	compare,
	suggestedStart,
	goalieStartsOverride,
	onGoalieStartsOverrideChange,
}: {
	player: SelectedPlayerDetails
	fantasyOutlook?: string
	fantasyOutlookError?: string | null
	compare?: boolean
	suggestedStart?: boolean
	goalieStartsOverride?: number | null
	onGoalieStartsOverrideChange?: (starts: number | null) => void
}) {
	const showAI = FEATURES.enableAI
	const isGoalie = player.playerProfile.position === 'G'
	const breakdown = player.projectionBreakdown

	return (
		<>
			<div className="flex items-stretch mb-6 flex-wrap md:flex-nowrap gap-4">
				<div className="glass-panel rounded-3xl p-5 w-full md:w-64 lg:w-64 flex flex-col items-center justify-center shrink-0">
					<PlayerHeadshot
						width={136}
						height={136}
						imageUrl={player.playerProfile.headshot}
						className="ring-2 ring-sky-400/35 bg-slate-900/70 shadow-lg"
					/>
					<h2 className="text-lg font-bold tracking-tight mt-4 text-white text-center">
						{player.playerProfile.firstName.default} {player.playerProfile.lastName.default}
					</h2>
					<div className="glass-pill rounded-full px-3 py-1 flex items-center mt-2.5 gap-2.5 text-sm">
						<NHLTeamLogo
							imageUrl={player.playerProfile.teamLogo}
							width={24}
							height={24}
							alt={`${player.playerProfile.currentTeamAbbrev}`}
						/>
						<span className="text-slate-300 font-medium">#{player.playerProfile.sweaterNumber}</span>
						<span className="text-slate-500">•</span>
						<span className="text-sky-300 font-semibold">
							{playerPosition(player.playerProfile.position)}
						</span>
					</div>
				</div>

				<div
					className={`glass-panel rounded-3xl p-5 flex flex-col items-center justify-center relative overflow-hidden ${
						!showAI || compare ? 'flex-grow' : 'w-full md:w-72 shrink-0'
					}`}
				>
					<div
						aria-hidden="true"
						className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-36 w-72 rounded-full bg-sky-400/15 blur-3xl"
					/>
					{suggestedStart && (
						<div className="absolute top-4 right-4 z-10">
							<FontAwesomeIcon
								icon={faCheckCircle}
								className="fa-fw h-7 w-7 text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.65)]"
								title="Projected higher weekly total"
							/>
						</div>
					)}
					<div className="relative flex-grow flex flex-col items-center justify-center py-1 w-full">
						<div className="text-6xl lg:text-7xl font-extrabold tracking-tight bg-gradient-to-b from-white to-sky-200 bg-clip-text text-transparent">
							{player.expectedWeeklyPointTotal.toFixed(2)}
						</div>
						<h3 className="font-semibold text-slate-200 text-center mt-1">
							Expected Weekly Fantasy Points
						</h3>
						<div className="text-sm text-slate-400 mt-1 text-center">
							{isGoalie
								? `${breakdown.projectedStarts ?? 0} projected starts of ${breakdown.teamGamesThisWeek} team ${breakdown.teamGamesThisWeek === 1 ? 'game' : 'games'} (${breakdown.startShare ?? 0}% share)`
								: `${breakdown.teamGamesThisWeek} ${breakdown.teamGamesThisWeek === 1 ? 'game' : 'games'} this week`}
						</div>

						{/* Breakdown Strip */}
						<div className="mt-4 w-full max-w-xl grid grid-cols-3 gap-2.5 text-center">
							<div className="glass-card rounded-2xl px-3 py-2.5">
								<div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
									Season Avg
								</div>
								<div className="text-base font-bold text-white mt-0.5">
									{breakdown.seasonAvgPerGame.toFixed(2)}{' '}
									<span className="text-xs font-normal text-slate-400">FP/G</span>
								</div>
							</div>
							<div className="glass-card rounded-2xl px-3 py-2.5">
								<div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
									{player.recentWindow === 0 ? 'Season Log' : `Last ${player.recentPerformance.length}`}
								</div>
								<div className="text-base font-bold text-white mt-0.5">
									{breakdown.recentAvgPerGame.toFixed(2)}{' '}
									<span className="text-xs font-normal text-slate-400">FP/G</span>
								</div>
							</div>
							<div className="glass-card rounded-2xl px-3 py-2.5">
								<div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
									{isGoalie ? 'Proj / Start' : 'Proj / Game'}
								</div>
								<div className="text-base font-bold text-sky-300 mt-0.5">
									{breakdown.projectedPerGame.toFixed(2)}{' '}
									<span className="text-xs font-normal text-slate-400">FP/G</span>
								</div>
							</div>
						</div>

						{/* Peripherals / Model context */}
						<div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
							<span className="glass-pill px-3 py-1 rounded-full">
								Model: {breakdown.weightsUsed.season}% Season • {breakdown.weightsUsed.recent}% Recent •{' '}
								{breakdown.weightsUsed.career}% Career
							</span>
							{!isGoalie && breakdown.hasRealtimePeripherals && (
								<span className="glass-pill px-3 py-1 rounded-full">
									Peripherals: {breakdown.hitsPerGame?.toFixed(1)} HIT/G •{' '}
									{breakdown.blocksPerGame?.toFixed(1)} BLK/G
								</span>
							)}
							{!isGoalie &&
								breakdown.toiTrendPct !== undefined &&
								Math.abs(breakdown.toiTrendPct) >= 4 && (
									<span
										className={`px-3 py-1 rounded-full border ${
											breakdown.toiTrendPct > 0
												? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
												: 'bg-amber-500/15 text-amber-300 border-amber-400/30'
										}`}
									>
										TOI {breakdown.toiTrendPct > 0 ? '+' : ''}
										{breakdown.toiTrendPct}%
									</span>
								)}
						</div>

						{/* Interactive Goalie Starts Override */}
						{isGoalie && onGoalieStartsOverrideChange && breakdown.teamGamesThisWeek > 0 && (
							<div className="mt-3.5 flex flex-wrap items-center justify-center gap-1.5 text-xs">
								<span className="text-slate-300 mr-1">Expected Starts:</span>
								<button
									type="button"
									onClick={() => onGoalieStartsOverrideChange(null)}
									className={`px-2.5 py-1 rounded-full transition-all ${
										goalieStartsOverride == null
											? 'glass-button-primary text-white font-medium'
											: 'glass-button text-slate-300'
									}`}
								>
									Auto
								</button>
								{Array.from({ length: breakdown.teamGamesThisWeek + 1 }, (_, i) => i).map((starts) => (
									<button
										key={starts}
										type="button"
										onClick={() => onGoalieStartsOverrideChange(starts)}
										className={`px-2.5 py-1 rounded-full transition-all ${
											goalieStartsOverride === starts
												? 'glass-button-primary text-white font-medium'
												: 'glass-button text-slate-300'
										}`}
									>
										{starts}
									</button>
								))}
							</div>
						)}
					</div>
				</div>

				{showAI && !compare && (
					<div className="glass-panel rounded-3xl p-5 flex flex-col justify-center flex-grow">
						<h2 className="text-lg font-semibold mb-3 text-white">Fantasy Outlook</h2>
						{fantasyOutlookError ? (
							<p className="text-sm text-slate-300">{fantasyOutlookError}</p>
						) : !fantasyOutlook ? (
							<FantasyOutlookSkeleton />
						) : (
							<p className="text-slate-100 leading-relaxed">{fantasyOutlook}</p>
						)}
					</div>
				)}
			</div>

			{showAI && compare && (
				<div className="glass-panel rounded-3xl p-5 flex flex-col justify-center flex-grow mb-6">
					<h2 className="text-lg font-semibold mb-3 text-white">Fantasy Outlook</h2>
					{fantasyOutlookError ? (
						<p className="text-sm text-slate-300">{fantasyOutlookError}</p>
					) : !fantasyOutlook ? (
						<FantasyOutlookSkeleton />
					) : (
						<p className="text-slate-100 leading-relaxed">{fantasyOutlook}</p>
					)}
				</div>
			)}
		</>
	)
}
