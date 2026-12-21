import { TradeDetails } from '@/app/lib/types/custom.types'
import { TradePlayerCard } from './trade-player-card'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheckCircle } from '@fortawesome/free-solid-svg-icons'

interface TradeOverviewProps {
	sideA: TradeDetails[]
	sideB: TradeDetails[]
	preferredSide: string
	onRemoveAlpha?: (playerId: number) => void
	onRemoveBeta?: (playerId: number) => void
}

export default function TradeOverview(props: TradeOverviewProps) {
	return (
		<div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
			<div>
				<div
					className={`flex justify-center items-center mb-4 min-h-11 px-4 py-2 rounded-2xl border ${
						props.preferredSide === 'outgoing'
							? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
							: 'glass-card border-white/10 text-white'
					}`}
				>
					<h2 className="text-lg font-bold tracking-tight flex justify-center">Outgoing</h2>
					{props.preferredSide === 'outgoing' && (
						<div className="ml-3">
							<FontAwesomeIcon icon={faCheckCircle} className="fa-fw h-5 w-5 text-emerald-300" />
						</div>
					)}
				</div>

				{props.sideA.length === 0 ? (
					<div className="glass-card rounded-2xl p-5 text-center text-sm text-slate-400">
						No outgoing players selected yet.
					</div>
				) : (
					props.sideA.map((details: TradeDetails) => (
						<TradePlayerCard
							key={details.playerProfile.playerId}
							details={details}
							onRemove={
								props.onRemoveAlpha
									? () => props.onRemoveAlpha?.(details.playerProfile.playerId)
									: undefined
							}
						/>
					))
				)}
			</div>

			<div>
				<div
					className={`flex justify-center items-center mb-4 min-h-11 px-4 py-2 rounded-2xl border ${
						props.preferredSide === 'incoming'
							? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
							: 'glass-card border-white/10 text-white'
					}`}
				>
					<h2 className="text-lg font-bold tracking-tight flex justify-center">Incoming</h2>
					{props.preferredSide === 'incoming' && (
						<div className="ml-3">
							<FontAwesomeIcon icon={faCheckCircle} className="fa-fw h-5 w-5 text-emerald-300" />
						</div>
					)}
				</div>

				{props.sideB.length === 0 ? (
					<div className="glass-card rounded-2xl p-5 text-center text-sm text-slate-400">
						No incoming players selected yet.
					</div>
				) : (
					props.sideB.map((details: TradeDetails) => (
						<TradePlayerCard
							key={details.playerProfile.playerId}
							details={details}
							onRemove={
								props.onRemoveBeta
									? () => props.onRemoveBeta?.(details.playerProfile.playerId)
									: undefined
							}
						/>
					))
				)}
			</div>
		</div>
	)
}
