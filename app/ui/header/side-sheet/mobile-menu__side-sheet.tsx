'use client'

import { Dialog, DialogBackdrop, DialogPanel, DialogTitle, TransitionChild } from '@headlessui/react'
import NavLinks from '../nav-links'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faX } from '@fortawesome/free-solid-svg-icons'
import { IceEdgeCrest } from '../../visuals/site-logo'

export default function MobileMenuSideSheet({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
	return (
		<Dialog open={isOpen} onClose={onClose} className="relative z-50">
			<DialogBackdrop
				transition
				className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity duration-300 ease-in-out data-[closed]:opacity-0"
			/>

			<div className="fixed inset-0 overflow-hidden">
				<div className="absolute inset-0 overflow-hidden" onClick={onClose}>
					<div className="pointer-events-none fixed inset-y-0 left-0 flex max-w-full pr-10">
						<DialogPanel
							transition
							className="pointer-events-auto relative w-screen max-w-xs transform transition duration-300 ease-in-out data-[closed]:-translate-x-full"
						>
							<TransitionChild>
								<div className="absolute right-0 top-0 -ml-8 flex pr-2 pt-4 duration-300 ease-in-out data-[closed]:opacity-0 sm:-ml-10 sm:pr-4">
									<button
										type="button"
										onClick={onClose}
										className="glass-button rounded-full h-9 w-9 flex items-center justify-center text-slate-200 hover:text-white"
									>
										<span className="sr-only">Close panel</span>
										<FontAwesomeIcon icon={faX} className="fa-fw h-3.5 w-3.5" />
									</button>
								</div>
							</TransitionChild>
							<div className="glass-modal flex h-full flex-col overflow-y-auto py-6">
								<div className="px-5">
									<DialogTitle className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-white mb-6 pb-4 border-b border-white/10">
										<IceEdgeCrest className="w-8 h-8" />
										<span>
											Ice<span className="text-sky-400">Edge</span>
										</span>
									</DialogTitle>
									<div className="flex flex-col gap-1">
										<NavLinks />
									</div>
								</div>
							</div>
						</DialogPanel>
					</div>
				</div>
			</div>
		</Dialog>
	)
}
