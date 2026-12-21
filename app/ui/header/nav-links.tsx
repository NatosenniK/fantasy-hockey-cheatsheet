'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import clsx from 'clsx'

const links = [
	{ name: 'Home', href: '/' },
	{ name: 'My Team', href: '/my-team' },
	{ name: 'Compare Tool', href: '/compare' },
	{ name: 'Trade Analyzer', href: '/trade-analyzer' },
]

export default function NavLinks() {
	const pathname = usePathname()
	return (
		<>
			{links.map((link) => {
				const isActive = pathname === link.href
				return (
					<Link
						key={link.name}
						href={link.href}
						className={clsx(
							'flex items-center justify-center rounded-full px-4 py-2 text-sm font-medium transition-all duration-200 mb-2 xl:mb-0',
							isActive
								? 'glass-button-primary text-white'
								: 'text-slate-300 hover:text-white hover:bg-white/10',
						)}
					>
						<span>{link.name}</span>
					</Link>
				)
			})}
		</>
	)
}
