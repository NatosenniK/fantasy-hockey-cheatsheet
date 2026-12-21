const shimmer =
	'before:absolute before:inset-0 before:-translate-x-full before:animate-[shimmer_2s_infinite] before:bg-gradient-to-r before:from-transparent before:via-white/10 before:to-transparent'

export default function PlayerStatSkeleton() {
	return (
		<div className="mt-6 flow-root w-full">
			<div className="inline-block min-w-full align-middle">
				<div className="grid gap-4 md:grid-cols-1 lg:grid-cols-3 mb-6">
					<CardSkeleton />
					<div className="lg:col-span-2">
						<CardSkeleton />
					</div>
				</div>

				<div className="h-5 w-48 rounded-full bg-white/10 mb-3" />
				<div className="grid gap-4 md:grid-cols-1 lg:grid-cols-3">
					<CardSkeleton />
					<CardSkeleton />
					<CardSkeleton />
				</div>

				<div className="glass-panel rounded-2xl mt-6 p-4">
					<div className="h-5 w-48 rounded-full bg-white/10 mb-3" />
					<CardSkeleton />
				</div>
			</div>
		</div>
	)
}

export function CardSkeleton() {
	return (
		<div className={`${shimmer} glass-panel relative overflow-hidden rounded-2xl p-4`}>
			<div className="flex items-center gap-2 mb-4">
				<div className="h-5 w-5 rounded-full bg-white/10" />
				<div className="h-5 w-28 rounded-full bg-white/10" />
			</div>
			<div className="flex items-center justify-center rounded-xl bg-white/[0.04] px-4 py-10">
				<div className="h-8 w-24 rounded-full bg-white/10" />
			</div>
		</div>
	)
}

export function FantasyOutlookSkeleton() {
	return (
		<div className={`${shimmer} relative overflow-hidden rounded-xl bg-white/[0.05] h-20 w-full`} />
	)
}

export function FantasyComparisonSkeleton() {
	return <FantasyOutlookSkeleton />
}

export function CardsSkeleton() {
	return (
		<>
			<CardSkeleton />
			<CardSkeleton />
			<CardSkeleton />
			<CardSkeleton />
		</>
	)
}

export function TableRowSkeleton() {
	return (
		<tr className={`${shimmer} relative overflow-hidden border-b border-white/10`}>
			{Array.from({ length: 13 }).map((_, idx) => (
				<td key={idx} className="px-4 py-4">
					<div className="h-5 w-10 rounded-full bg-white/10" />
				</td>
			))}
		</tr>
	)
}
