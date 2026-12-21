'use client'

import { useMemo, useState } from 'react'
import TradeSearch from '../search/trade-search'
import { GeminiAPI } from '@/app/lib/api/external/gemini/gemini-ai.api'
import TradeOverview from './trade-overview'
import { FEATURES, calculateSeasonFantasyPoints } from '@/app/lib/config'
import { TradeDetails } from '@/app/lib/types/custom.types'
import { useScoring } from '@/app/context/scoring-context'

export default function TradeCalculator() {
	const { scoring } = useScoring()
	const [tradeSideAlpha, setTradeSideAlpha] = useState<TradeDetails[]>([])
	const [tradeSideBeta, setTradeSideBeta] = useState<TradeDetails[]>([])
	const [tradeOutlook, setTradeOutlook] = useState<string>('')
	const [tradePreferredSide, setTradePreferredSide] = useState<string>('')
	const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false)
	const [analysisError, setAnalysisError] = useState<string | null>(null)
	const [searchKeyAlpha, setSearchKeyAlpha] = useState(0)
	const [searchKeyBeta, setSearchKeyBeta] = useState(0)

	const handleTradeSideAlphaSelection = (details: TradeDetails) => {
		setTradeSideAlpha((prev) =>
			prev.some((p) => p.playerProfile.playerId === details.playerProfile.playerId) ? prev : [...prev, details],
		)
		setSearchKeyAlpha((prev) => prev + 1)
		setTradeOutlook('')
		setTradePreferredSide('')
		setAnalysisError(null)
	}

	const handleTradeSideBetaSelection = (details: TradeDetails) => {
		setTradeSideBeta((prev) =>
			prev.some((p) => p.playerProfile.playerId === details.playerProfile.playerId) ? prev : [...prev, details],
		)
		setSearchKeyBeta((prev) => prev + 1)
		setTradeOutlook('')
		setTradePreferredSide('')
		setAnalysisError(null)
	}

	const removeAlphaPlayer = (playerId: number) => {
		setTradeSideAlpha((prev) => prev.filter((p) => p.playerProfile.playerId !== playerId))
		setTradeOutlook('')
		setTradePreferredSide('')
	}

	const removeBetaPlayer = (playerId: number) => {
		setTradeSideBeta((prev) => prev.filter((p) => p.playerProfile.playerId !== playerId))
		setTradeOutlook('')
		setTradePreferredSide('')
	}

	const statsComparison = useMemo(() => {
		const summarize = (players: TradeDetails[]) => {
			let totalPoints = 0
			let totalPpg = 0
			for (const p of players) {
				const res = calculateSeasonFantasyPoints(p.playerProfile, scoring, p.realtimeStats)
				totalPoints += res.totalPoints
				totalPpg += res.pointsPerGame
			}
			return {
				totalPoints,
				avgPpg: players.length > 0 ? totalPpg / players.length : 0,
				combinedPpg: totalPpg,
			}
		}

		const outgoing = summarize(tradeSideAlpha)
		const incoming = summarize(tradeSideBeta)

		let statPreferredSide = 'indeterminate'
		if (tradeSideAlpha.length > 0 && tradeSideBeta.length > 0) {
			if (incoming.totalPoints > outgoing.totalPoints + 1) {
				statPreferredSide = 'incoming'
			} else if (outgoing.totalPoints > incoming.totalPoints + 1) {
				statPreferredSide = 'outgoing'
			}
		}

		return { outgoing, incoming, statPreferredSide }
	}, [tradeSideAlpha, tradeSideBeta, scoring])

	const analyzeTrade = async () => {
		if (!FEATURES.enableAI || tradeSideAlpha.length < 1 || tradeSideBeta.length < 1) {
			return
		}

		setIsAnalyzing(true)
		setAnalysisError(null)
		try {
			const summary = await GeminiAPI.compareTrade(
				tradeSideAlpha.map((p) => p.playerProfile),
				tradeSideBeta.map((p) => p.playerProfile),
			)
			setTradeOutlook(summary.tradeAnalysis)
			setTradePreferredSide(summary.preferredSide)
		} catch (error) {
			console.error('Error fetching trade analysis:', error)
			setAnalysisError('Unable to load AI trade analysis right now.')
		} finally {
			setIsAnalyzing(false)
		}
	}

	const clearTrade = () => {
		setTradeOutlook('')
		setTradePreferredSide('')
		setAnalysisError(null)
		setTradeSideAlpha([])
		setTradeSideBeta([])
		setSearchKeyAlpha((prev) => prev + 1)
		setSearchKeyBeta((prev) => prev + 1)
	}

	const hasBothSides = tradeSideAlpha.length > 0 && tradeSideBeta.length > 0
	const hasAnyPlayers = tradeSideAlpha.length > 0 || tradeSideBeta.length > 0
	const effectivePreferredSide = tradePreferredSide || statsComparison.statPreferredSide

	return (
		<>
			<div>
				<h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-6 flex justify-center">
					Trade Analyzer
				</h1>
			</div>

			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				<div className="glass-panel rounded-3xl p-5">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-3 text-center">
						Outgoing Players
					</h2>
					<TradeSearch
						key={`alpha-${searchKeyAlpha}`}
						placeholder="Search to add an outgoing player..."
						onPlayerSelection={(e) => {
							if (e) handleTradeSideAlphaSelection(e)
						}}
					/>
				</div>
				<div className="glass-panel rounded-3xl p-5">
					<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400 mb-3 text-center">
						Incoming Players
					</h2>
					<TradeSearch
						key={`beta-${searchKeyBeta}`}
						placeholder="Search to add an incoming player..."
						onPlayerSelection={(e) => {
							if (e) handleTradeSideBetaSelection(e)
						}}
					/>
				</div>
			</div>

			{hasAnyPlayers && (
				<div className="mt-5 flex justify-center gap-3 mb-4">
					{FEATURES.enableAI && hasBothSides && (
						<button
							onClick={analyzeTrade}
							disabled={isAnalyzing}
							className="glass-button-primary flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white disabled:opacity-50"
						>
							{isAnalyzing ? 'Analyzing Trade...' : 'Run AI Trade Analysis'}
						</button>
					)}
					<button
						onClick={clearTrade}
						className="glass-button flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-medium text-slate-100"
					>
						Clear Trade
					</button>
				</div>
			)}

			{hasBothSides && (
				<div className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-col justify-center mt-4">
					<h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-300 mb-4 text-center">
						Season Fantasy Value Summary
					</h2>
					<div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-center">
						<div className="glass-card rounded-2xl p-4">
							<div className="text-[11px] uppercase tracking-wider text-slate-400">Outgoing Total FP</div>
							<div className="text-3xl font-extrabold text-white mt-1">
								{statsComparison.outgoing.totalPoints.toFixed(1)}
							</div>
							<div className="text-xs text-slate-300 mt-1">
								Combined {statsComparison.outgoing.combinedPpg.toFixed(2)} FP/G
							</div>
						</div>
						<div className="glass-card rounded-2xl p-4 flex flex-col justify-center">
							<div className="text-[11px] uppercase tracking-wider text-slate-400">
								Net Difference (Incoming - Outgoing)
							</div>
							<div
								className={`text-3xl font-extrabold mt-1 ${
									statsComparison.incoming.totalPoints - statsComparison.outgoing.totalPoints > 0
										? 'text-emerald-300'
										: statsComparison.incoming.totalPoints - statsComparison.outgoing.totalPoints < 0
											? 'text-rose-300'
											: 'text-white'
								}`}
							>
								{statsComparison.incoming.totalPoints - statsComparison.outgoing.totalPoints > 0
									? '+'
									: ''}
								{(statsComparison.incoming.totalPoints - statsComparison.outgoing.totalPoints).toFixed(
									1,
								)}{' '}
								FP
							</div>
							<div className="text-xs text-slate-300 mt-1">
								{effectivePreferredSide === 'incoming'
									? 'Favors Incoming side'
									: effectivePreferredSide === 'outgoing'
										? 'Favors Outgoing side'
										: 'Roughly even value'}
							</div>
						</div>
						<div className="glass-card rounded-2xl p-4">
							<div className="text-[11px] uppercase tracking-wider text-slate-400">Incoming Total FP</div>
							<div className="text-3xl font-extrabold text-white mt-1">
								{statsComparison.incoming.totalPoints.toFixed(1)}
							</div>
							<div className="text-xs text-slate-300 mt-1">
								Combined {statsComparison.incoming.combinedPpg.toFixed(2)} FP/G
							</div>
						</div>
					</div>

					{analysisError && <p className="text-sm text-rose-300 mt-3 text-center">{analysisError}</p>}
					{tradeOutlook && (
						<p className="text-slate-100 leading-relaxed mt-4 pt-4 border-t border-white/10">
							{tradeOutlook}
						</p>
					)}
				</div>
			)}

			{hasAnyPlayers && (
				<TradeOverview
					sideA={tradeSideAlpha}
					sideB={tradeSideBeta}
					preferredSide={effectivePreferredSide}
					onRemoveAlpha={removeAlphaPlayer}
					onRemoveBeta={removeBetaPlayer}
				/>
			)}
		</>
	)
}
