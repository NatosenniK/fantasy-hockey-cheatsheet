import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import { HeaderElement } from './ui/header/header'
import { FooterElement } from './ui/footer/footer'
import { SessionProvider } from './context/session-context'
import { ScoringProvider } from './context/scoring-context'

const geistSans = localFont({
	src: './fonts/GeistVF.woff',
	variable: '--font-geist-sans',
	weight: '100 900',
})
const geistMono = localFont({
	src: './fonts/GeistMonoVF.woff',
	variable: '--font-geist-mono',
	weight: '100 900',
})

export const metadata: Metadata = {
	title: 'IceEdge | Fantasy Hockey Projections',
	description:
		'NHL fantasy hockey weekly projections, ESPN team sync, matchup scoreboard, player comparison, and trade analyzer.',
}

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode
}>) {
	return (
		<html lang="en" className="dark">
			<body className={`${geistSans.variable} ${geistMono.variable} antialiased relative text-slate-100`}>
				{/* Ambient Glacial Light Field for Liquid Glass Refraction */}
				<div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
					<div className="absolute -top-40 -left-32 h-[34rem] w-[34rem] rounded-full bg-sky-500/20 blur-[130px]" />
					<div className="absolute top-1/4 -right-32 h-[30rem] w-[30rem] rounded-full bg-cyan-400/15 blur-[130px]" />
					<div className="absolute bottom-[-10rem] left-1/3 h-[28rem] w-[38rem] rounded-full bg-indigo-500/15 blur-[140px]" />
					<div
						className="absolute inset-0 opacity-[0.03]"
						style={{
							backgroundImage:
								'radial-gradient(rgba(255,255,255,0.8) 1px, transparent 1px)',
							backgroundSize: '28px 28px',
						}}
					/>
				</div>

				<SessionProvider>
					<ScoringProvider>
						<div className="min-h-screen flex flex-col">
							<HeaderElement />
							<div className="flex-1 max-w-screen-2xl w-full mx-auto px-4 sm:px-6">{children}</div>
							<FooterElement />
						</div>
					</ScoringProvider>
				</SessionProvider>
			</body>
		</html>
	)
}
