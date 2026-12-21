import { IceEdgeCrest } from '../visuals/site-logo'

export function FooterElement() {
	return (
		<footer className="mt-12 border-t border-white/10 py-6 flex items-center justify-center gap-2 text-sm text-slate-400">
			<IceEdgeCrest className="w-5 h-5" />
			<span className="font-semibold text-slate-200">
				Ice<span className="text-sky-400">Edge</span>
			</span>
			<span className="text-slate-600">•</span>
			<span>Fantasy Hockey Projections</span>
		</footer>
	)
}
