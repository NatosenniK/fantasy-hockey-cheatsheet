'use client'

import { MobileMenuButton } from '../visuals/mobile-menu-button'
import SiteLogo from '../visuals/site-logo'
import NavLinks from './nav-links'
import { ScoringSettingsButton } from './scoring-settings-modal'

export function HeaderElement() {
	return (
		<header className="sticky top-0 z-40 px-4 sm:px-6 pt-3">
			<nav className="glass-nav rounded-2xl px-4 lg:px-5 py-2.5 mx-auto max-w-screen-2xl">
				<div className="flex flex-wrap justify-between items-center gap-3">
					<SiteLogo />

					<div className="flex items-center gap-2 lg:order-1">
						<div className="xl:hidden flex items-center gap-2">
							<ScoringSettingsButton />
							<MobileMenuButton />
						</div>
					</div>
					<div
						className="hidden items-center gap-2 xl:flex xl:w-auto lg:order-2"
						id="mobile-menu-2"
					>
						<div className="glass-pill rounded-full p-1 flex items-center gap-1">
							<NavLinks />
						</div>
						<ScoringSettingsButton />
					</div>
				</div>
			</nav>
		</header>
	)
}
