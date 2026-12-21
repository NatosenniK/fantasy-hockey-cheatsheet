'use client'

import { useState } from 'react'
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import { ESPNCredentialsInput } from '@/app/lib/api/external/espn/espn.types'

export interface StoredESPNConfig {
	leagueId: string
	swid: string
	espnS2: string
}

export const ESPN_STORAGE_KEY = 'fhc-espn-config-v1'

export function ESPNConnectionForm({
	initialConfig,
	usingEnvCredentials = false,
	onSave,
	onCancel,
	onClearLocal,
	submitLabel = 'Save & Sync League',
}: {
	initialConfig: StoredESPNConfig
	usingEnvCredentials?: boolean
	onSave: (config: ESPNCredentialsInput, importScoring: boolean) => void
	onCancel?: () => void
	onClearLocal?: () => void
	submitLabel?: string
}) {
	const [leagueId, setLeagueId] = useState(initialConfig.leagueId)
	const [swid, setSwid] = useState(initialConfig.swid)
	const [espnS2, setEspnS2] = useState(initialConfig.espnS2)
	const [importScoring, setImportScoring] = useState(true)
	const [showGuide, setShowGuide] = useState(false)

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		onSave(
			{
				leagueId: leagueId.trim(),
				swid: swid.trim(),
				espnS2: espnS2.trim(),
			},
			importScoring,
		)
	}

	return (
		<form onSubmit={handleSubmit} className="space-y-4">
			<div>
				<label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
					ESPN League ID <span className="text-rose-400">*</span>
				</label>
				<input
					type="text"
					value={leagueId}
					onChange={(e) => setLeagueId(e.target.value)}
					placeholder="e.g. 18582 (from your ESPN league URL)"
					required
					className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400"
				/>
			</div>

			<div className="glass-card rounded-2xl p-4 space-y-3">
				<div className="flex items-center justify-between gap-2">
					<span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
						Private League Cookies{' '}
						<span className="text-slate-400 normal-case font-normal">(optional for public leagues)</span>
					</span>
					<button
						type="button"
						onClick={() => setShowGuide((v) => !v)}
						className="text-xs text-sky-300 hover:text-sky-200 underline shrink-0"
					>
						{showGuide ? 'Hide guide' : 'How to find these?'}
					</button>
				</div>

				{showGuide && (
					<ol className="text-xs text-slate-300 space-y-1.5 list-decimal list-inside bg-slate-950/60 rounded-xl p-3 border border-white/10">
						<li>
							Log into <span className="text-white font-medium">fantasy.espn.com</span> on a desktop
							browser.
						</li>
						<li>
							Open DevTools (<kbd className="px-1.5 py-0.5 rounded bg-white/10 text-slate-200">F12</kbd>) →{' '}
							<span className="text-white font-medium">Application</span> tab (Chrome/Edge) or{' '}
							<span className="text-white font-medium">Storage</span> tab (Firefox) →{' '}
							<span className="text-white font-medium">Cookies</span>.
						</li>
						<li>
							Copy the values for <code className="text-sky-300">SWID</code> and{' '}
							<code className="text-sky-300">espn_s2</code> and paste them below.
						</li>
					</ol>
				)}

				<div>
					<label className="block text-xs font-medium text-slate-300 mb-1">SWID Cookie</label>
					<input
						type="text"
						value={swid}
						onChange={(e) => setSwid(e.target.value)}
						placeholder="{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}"
						className="glass-input w-full rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-slate-400 font-mono"
					/>
				</div>

				<div>
					<label className="block text-xs font-medium text-slate-300 mb-1">espn_s2 Cookie</label>
					<textarea
						rows={2}
						value={espnS2}
						onChange={(e) => setEspnS2(e.target.value)}
						placeholder="Paste espn_s2 cookie value..."
						className="glass-input w-full rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-slate-400 font-mono"
					/>
				</div>
			</div>

			<label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
				<input
					type="checkbox"
					checked={importScoring}
					onChange={(e) => setImportScoring(e.target.checked)}
					className="rounded border-white/20 bg-slate-900/60 text-sky-400"
				/>
				<span>Automatically sync this league&apos;s ESPN scoring weights</span>
			</label>

			<p className="text-xs text-slate-400">
				{usingEnvCredentials
					? 'Currently using server environment variables. Saving here overrides them in your browser only.'
					: 'Saved locally in your browser (localStorage) only — never stored in a database or shared with other visitors.'}
			</p>

			<div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-white/10">
				{onClearLocal ? (
					<button
						type="button"
						onClick={onClearLocal}
						className="glass-button rounded-full px-3.5 py-2 text-xs text-slate-300"
					>
						Disconnect / Clear Saved
					</button>
				) : (
					<div />
				)}
				<div className="flex gap-2">
					{onCancel && (
						<button
							type="button"
							onClick={onCancel}
							className="glass-button rounded-full px-4 py-2 text-sm text-slate-200"
						>
							Cancel
						</button>
					)}
					<button
						type="submit"
						className="glass-button-primary rounded-full px-5 py-2 text-sm font-semibold text-white"
					>
						{submitLabel}
					</button>
				</div>
			</div>
		</form>
	)
}

export function ESPNConnectModal({
	isOpen,
	onClose,
	initialConfig,
	usingEnvCredentials,
	onSave,
	onClearLocal,
}: {
	isOpen: boolean
	onClose: () => void
	initialConfig: StoredESPNConfig
	usingEnvCredentials: boolean
	onSave: (config: ESPNCredentialsInput, importScoring: boolean) => void
	onClearLocal: () => void
}) {
	return (
		<Dialog open={isOpen} onClose={onClose} className="relative z-50">
			<DialogBackdrop className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" />
			<div className="fixed inset-0 flex w-screen items-center justify-center p-4 overflow-y-auto">
				<DialogPanel className="glass-modal w-full max-w-lg rounded-3xl p-6 sm:p-7 text-white my-8">
					<DialogTitle className="text-xl font-bold tracking-tight mb-1">ESPN League Connection</DialogTitle>
					<p className="text-sm text-slate-300 mb-5">
						Connect any public or private ESPN Fantasy Hockey league to project your weekly roster and
						matchup.
					</p>

					<ESPNConnectionForm
						initialConfig={initialConfig}
						usingEnvCredentials={usingEnvCredentials}
						onSave={(cfg, importScoring) => {
							onSave(cfg, importScoring)
							onClose()
						}}
						onCancel={onClose}
						onClearLocal={() => {
							onClearLocal()
							onClose()
						}}
					/>
				</DialogPanel>
			</div>
		</Dialog>
	)
}
