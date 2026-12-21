'use client'

import { useState } from 'react'
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faSliders } from '@fortawesome/free-solid-svg-icons'
import { useScoring } from '@/app/context/scoring-context'
import { GoalieScoringWeights, ScoringSettings, SkaterScoringWeights } from '@/app/lib/config'

const SKATER_FIELDS: Array<{ key: keyof SkaterScoringWeights; label: string }> = [
	{ key: 'goal', label: 'Goals (G)' },
	{ key: 'assist', label: 'Assists (A)' },
	{ key: 'plusMinus', label: 'Plus/Minus (+/-)' },
	{ key: 'pim', label: 'Penalty Min (PIM)' },
	{ key: 'powerPlayPoint', label: 'Power Play Pt (PPP)' },
	{ key: 'shorthandedGoal', label: 'SH Goal (SHG)' },
	{ key: 'shorthandedAssist', label: 'SH Assist (SHA)' },
	{ key: 'shot', label: 'Shots on Goal (SOG)' },
	{ key: 'hit', label: 'Hits (HIT)' },
	{ key: 'blockedShot', label: 'Blocked Shots (BLK)' },
	{ key: 'defensemanPointBonus', label: 'Defenseman Pt (DEF)' },
]

const GOALIE_FIELDS: Array<{ key: keyof GoalieScoringWeights; label: string }> = [
	{ key: 'win', label: 'Wins (W)' },
	{ key: 'goalsAgainst', label: 'Goals Against (GA)' },
	{ key: 'save', label: 'Saves (SV)' },
	{ key: 'shutout', label: 'Shutouts (SO)' },
	{ key: 'otLoss', label: 'OT Losses (OTL)' },
]

export function ScoringSettingsButton() {
	const { scoring, isCustom, updateScoring, resetScoring } = useScoring()
	const [isOpen, setIsOpen] = useState(false)
	const [draft, setDraft] = useState<ScoringSettings>(scoring)

	const openModal = () => {
		setDraft(scoring)
		setIsOpen(true)
	}

	const handleSkaterChange = (key: keyof SkaterScoringWeights, value: string) => {
		const num = Number(value)
		setDraft((prev) => ({
			...prev,
			skater: { ...prev.skater, [key]: Number.isNaN(num) ? 0 : num },
		}))
	}

	const handleGoalieChange = (key: keyof GoalieScoringWeights, value: string) => {
		const num = Number(value)
		setDraft((prev) => ({
			...prev,
			goalie: { ...prev.goalie, [key]: Number.isNaN(num) ? 0 : num },
		}))
	}

	const handleSave = () => {
		updateScoring(draft)
		setIsOpen(false)
	}

	const handleReset = () => {
		resetScoring()
		setIsOpen(false)
	}

	return (
		<>
			<button
				type="button"
				onClick={openModal}
				className="glass-button relative flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium text-slate-100"
				title="Configure league scoring weights"
			>
				<FontAwesomeIcon icon={faSliders} className="fa-fw h-3.5 w-3.5 text-sky-300" />
				<span className="hidden sm:inline">Scoring</span>
				{isCustom && <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]" title="Custom scoring active" />}
			</button>

			<Dialog open={isOpen} onClose={() => setIsOpen(false)} className="relative z-50">
				<DialogBackdrop className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" />
				<div className="fixed inset-0 flex w-screen items-center justify-center p-4 overflow-y-auto">
					<DialogPanel className="glass-modal w-full max-w-2xl rounded-3xl p-6 sm:p-7 text-white my-8">
						<DialogTitle className="text-xl font-bold tracking-tight">League Scoring Settings</DialogTitle>
						<p className="text-sm text-slate-300 mt-1">
							Customize point weights to match your fantasy league. Saved locally in your browser and
							applied immediately to all projections and trade values.
						</p>

						<div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
							<div className="glass-card rounded-2xl p-4">
								<h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300 mb-3">
									Skaters
								</h3>
								<div className="space-y-2">
									{SKATER_FIELDS.map(({ key, label }) => (
										<label key={key} className="flex items-center justify-between gap-2 text-sm">
											<span className="text-slate-200">{label}</span>
											<input
												type="number"
												step="0.1"
												value={draft.skater[key]}
												onChange={(e) => handleSkaterChange(key, e.target.value)}
												className="glass-input w-20 rounded-xl px-2.5 py-1 text-right text-sm text-white"
											/>
										</label>
									))}
								</div>
							</div>

							<div className="glass-card rounded-2xl p-4">
								<h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300 mb-3">
									Goaltenders
								</h3>
								<div className="space-y-2">
									{GOALIE_FIELDS.map(({ key, label }) => (
										<label key={key} className="flex items-center justify-between gap-2 text-sm">
											<span className="text-slate-200">{label}</span>
											<input
												type="number"
												step="0.1"
												value={draft.goalie[key]}
												onChange={(e) => handleGoalieChange(key, e.target.value)}
												className="glass-input w-20 rounded-xl px-2.5 py-1 text-right text-sm text-white"
											/>
										</label>
									))}
								</div>
							</div>
						</div>

						<div className="mt-6 flex flex-wrap justify-between items-center gap-3 border-t border-white/10 pt-4">
							<button
								type="button"
								onClick={handleReset}
								className="glass-button rounded-full px-4 py-2 text-sm text-slate-200"
							>
								Reset to Defaults
							</button>
							<div className="flex gap-2">
								<button
									type="button"
									onClick={() => setIsOpen(false)}
									className="glass-button rounded-full px-4 py-2 text-sm text-slate-200"
								>
									Cancel
								</button>
								<button
									type="button"
									onClick={handleSave}
									className="glass-button-primary rounded-full px-5 py-2 text-sm font-semibold text-white"
								>
									Save Scoring
								</button>
							</div>
						</div>
					</DialogPanel>
				</div>
			</Dialog>
		</>
	)
}
