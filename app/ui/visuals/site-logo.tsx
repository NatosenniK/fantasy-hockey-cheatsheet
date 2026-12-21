import Link from 'next/link'

export function IceEdgeCrest({ className = 'w-10 h-10' }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 44 44"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
			className={className}
			aria-hidden="true"
		>
			<defs>
				<linearGradient id="iceedge-shield-bg" x1="6" y1="4" x2="38" y2="40" gradientUnits="userSpaceOnUse">
					<stop offset="0%" stopColor="#0f172a" />
					<stop offset="100%" stopColor="#1e293b" />
				</linearGradient>
				<linearGradient id="iceedge-border" x1="6" y1="2" x2="38" y2="42" gradientUnits="userSpaceOnUse">
					<stop offset="0%" stopColor="#38bdf8" />
					<stop offset="55%" stopColor="#0ea5e9" />
					<stop offset="100%" stopColor="#0284c7" />
				</linearGradient>
				<linearGradient id="iceedge-line" x1="11" y1="25" x2="33" y2="11" gradientUnits="userSpaceOnUse">
					<stop offset="0%" stopColor="#7dd3fc" />
					<stop offset="100%" stopColor="#38bdf8" />
				</linearGradient>
			</defs>

			{/* Outer Shield Crest */}
			<path
				d="M22 3L37 8.5V20.5C37 30.2 30.6 37.5 22 41C13.4 37.5 7 30.2 7 20.5V8.5L22 3Z"
				fill="url(#iceedge-shield-bg)"
				stroke="url(#iceedge-border)"
				strokeWidth="2.2"
				strokeLinejoin="round"
			/>

			{/* Subtle Ice Sheen */}
			<path
				d="M22 5.2L34.8 10V16.5L9.2 24.5V10L22 5.2Z"
				fill="#38bdf8"
				fillOpacity="0.08"
			/>

			{/* Rising Analytics Trend Line */}
			<path
				d="M12.5 24L18.5 18.5L23.5 21L31.5 12.5"
				stroke="url(#iceedge-line)"
				strokeWidth="2.6"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
			<circle cx="31.5" cy="12.5" r="2.6" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="1.2" />

			{/* Geometric Hockey Puck */}
			<ellipse cx="22" cy="29.5" rx="8.5" ry="2.6" fill="#38bdf8" fillOpacity="0.95" />
			<path
				d="M13.5 29.5V32.3C13.5 33.7 17.3 34.9 22 34.9C26.7 34.9 30.5 33.7 30.5 32.3V29.5"
				fill="#0284c7"
			/>
			<ellipse cx="22" cy="29.5" rx="8.5" ry="2.6" fill="#7dd3fc" />
		</svg>
	)
}

export default function SiteLogo() {
	return (
		<Link href="/" className="group flex items-center gap-2.5 leading-none select-none">
			<IceEdgeCrest className="w-10 h-10 shrink-0 transition-transform duration-200 group-hover:scale-105" />
			<div className="flex flex-col">
				<span className="text-2xl font-extrabold tracking-tight text-white">
					Ice<span className="bg-gradient-to-r from-sky-300 to-cyan-400 bg-clip-text text-transparent">Edge</span>
				</span>
				<span className="hidden sm:block text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-400 mt-0.5">
					Fantasy Hockey
				</span>
			</div>
		</Link>
	)
}
