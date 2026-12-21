'use client'

import { useEffect, useMemo, useState } from 'react'
import Search from '../search/search'
import CompareGoalies from './compare-goalies'
import CompareSkaters from './compare-skaters'
import { GeminiAPI } from '@/app/lib/api/external/gemini/gemini-ai.api'
import { GetPlayerStatsAgainstUpcomingOpponents } from '@/app/utils/fetch-player-stats-vs-upcoming-opps'
import { FantasyOutlookSkeleton } from '../visuals/skeletons'
import { Button } from '@headlessui/react'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'
import { FEATURES } from '@/app/lib/config'
import { recalculatePlayerProjection, useScoring } from '@/app/context/scoring-context'

export default function SearchCompare() {
	const { scoring } = useScoring()
	const [rawFirstPlayer, setRawFirstPlayer] = useState<SelectedPlayerDetails | null>(null)
	const [rawSecondPlayer, setRawSecondPlayer] = useState<SelectedPlayerDetails | null>(null)
	const [firstGoalieStarts, setFirstGoalieStarts] = useState<number | null>(null)
	const [secondGoalieStarts, setSecondGoalieStarts] = useState<number | null>(null)
	const [comparisonState, setComparisonState] = useState<{
		requestKey: string
		summary: string
		error: string | null
	}>({ requestKey: '', summary: '', error: null })
	const [resetCounter, setResetCounter] = useState(0)

	const firstPlayer = useMemo(
		() => (rawFirstPlayer ? recalculatePlayerProjection(rawFirstPlayer, scoring, firstGoalieStarts) : null),
		[rawFirstPlayer, scoring, firstGoalieStarts],
	)

	const secondPlayer = useMemo(
		() => (rawSecondPlayer ? recalculatePlayerProjection(rawSecondPlayer, scoring, secondGoalieStarts) : null),
		[rawSecondPlayer, scoring, secondGoalieStarts],
	)

	const handleFirstSelection = (player: SelectedPlayerDetails | null) => {
		setRawFirstPlayer(player)
		setFirstGoalieStarts(null)
	}

	const handleSecondSelection = (player: SelectedPlayerDetails | null) => {
		setRawSecondPlayer(player)
		setSecondGoalieStarts(null)
	}

	const comparisonKey =
		firstPlayer && secondPlayer
			? `${firstPlayer.playerProfile.playerId}-${firstPlayer.recentPerformance.length}-${secondPlayer.playerProfile.playerId}-${secondPlayer.recentPerformance.length}`
			: ''

	useEffect(() => {
		if (!FEATURES.enableAI || !firstPlayer || !secondPlayer) {
			return
		}

		let cancelled = false

		const firstStats = GetPlayerStatsAgainstUpcomingOpponents(
			firstPlayer.games,
			firstPlayer.prevStats,
			firstPlayer.playerProfile,
		)
		const secondStats = GetPlayerStatsAgainstUpcomingOpponents(
			secondPlayer.games,
			secondPlayer.prevStats,
			secondPlayer.playerProfile,
		)

		GeminiAPI.fetchFantasyComparison(
			firstPlayer.playerProfile,
			firstPlayer.recentPerformance,
			firstStats,
			secondPlayer.playerProfile,
			secondPlayer.recentPerformance,
			secondStats,
		)
			.then((summary) => {
				if (!cancelled) {
					setComparisonState({ requestKey: comparisonKey, summary, error: null })
				}
			})
			.catch((error) => {
				console.error('Error fetching fantasy comparison:', error)
				if (!cancelled) {
					setComparisonState({
						requestKey: comparisonKey,
						summary: '',
						error: 'Unable to load AI comparison right now.',
					})
				}
			})

		return () => {
			cancelled = true
		}
	}, [firstPlayer, secondPlayer, comparisonKey])

	const isComparisonCurrent = comparisonState.requestKey === comparisonKey
	const fantasyComparison = isComparisonCurrent ? comparisonState.summary : ''
	const comparisonError = isComparisonCurrent ? comparisonState.error : null

	function clearSelections() {
		setComparisonState({ requestKey: '', summary: '', error: null })
		setRawFirstPlayer(null)
		setRawSecondPlayer(null)
		setFirstGoalieStarts(null)
		setSecondGoalieStarts(null)
		setResetCounter((prev) => prev + 1)
	}

	const pointDiff =
		firstPlayer && secondPlayer
			? Math.abs(firstPlayer.expectedWeeklyPointTotal - secondPlayer.expectedWeeklyPointTotal)
			: 0

	const recommendedPlayer =
		firstPlayer && secondPlayer
			? firstPlayer.expectedWeeklyPointTotal > secondPlayer.expectedWeeklyPointTotal
				? firstPlayer
				: secondPlayer.expectedWeeklyPointTotal > firstPlayer.expectedWeeklyPointTotal
					? secondPlayer
					: null
			: null

	return (
		<>
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				<Search
					key={`compare-first-${resetCounter}`}
					placeholder="Enter first player name..."
					onPlayerSelection={handleFirstSelection}
					hideLoading={true}
				/>
				<Search
					key={`compare-second-${resetCounter}`}
					placeholder="Enter second player name..."
					onPlayerSelection={handleSecondSelection}
					hideLoading={true}
				/>
			</div>

			{firstPlayer && secondPlayer && (
				<>
					<div className="glass-panel rounded-3xl p-5 flex flex-col justify-center flex-grow mt-6">
						<h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300 mb-2">
							Projected Start Summary
						</h2>
						{recommendedPlayer ? (
							<p className="text-slate-200 text-base">
								<span className="font-bold text-emerald-300">
									{recommendedPlayer.playerProfile.firstName.default}{' '}
									{recommendedPlayer.playerProfile.lastName.default}
								</span>{' '}
								projects higher by{' '}
								<span className="font-bold text-white">{pointDiff.toFixed(2)} pts</span> this week (
								{firstPlayer.playerProfile.lastName.default}:{' '}
								{firstPlayer.expectedWeeklyPointTotal.toFixed(2)} pts in {firstPlayer.games.length} team
								GP vs. {secondPlayer.playerProfile.lastName.default}:{' '}
								{secondPlayer.expectedWeeklyPointTotal.toFixed(2)} pts in {secondPlayer.games.length}{' '}
								team GP).
							</p>
						) : (
							<p className="text-slate-200">
								Both players are projected for an identical{' '}
								<span className="font-semibold text-white">
									{firstPlayer.expectedWeeklyPointTotal.toFixed(2)} pts
								</span>{' '}
								this week.
							</p>
						)}

						{FEATURES.enableAI && (
							<div className="mt-4 pt-4 border-t border-white/10">
								<h3 className="text-sm font-semibold mb-2 text-white">AI Analysis</h3>
								{comparisonError ? (
									<p className="text-sm text-slate-300">{comparisonError}</p>
								) : !fantasyComparison ? (
									<FantasyOutlookSkeleton />
								) : (
									<p className="text-white leading-relaxed">{fantasyComparison}</p>
								)}
							</div>
						)}
					</div>
					<div className="flex justify-center">
						<Button
							type="button"
							className="glass-button mt-4 px-8 rounded-full py-2.5 text-sm font-medium text-white"
							onClick={clearSelections}
						>
							Clear Selections
						</Button>
					</div>
				</>
			)}

			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				{firstPlayer && (
					<div className="mt-4">
						<h2 className="text-lg font-semibold">Player Stats</h2>
						{firstPlayer.playerProfile.position === 'G' ? (
							<CompareGoalies
								player={firstPlayer}
								suggestedStart={
									secondPlayer
										? firstPlayer.expectedWeeklyPointTotal > secondPlayer.expectedWeeklyPointTotal
										: false
								}
								goalieStartsOverride={firstGoalieStarts}
								onGoalieStartsOverrideChange={setFirstGoalieStarts}
							/>
						) : (
							<CompareSkaters
								player={firstPlayer}
								suggestedStart={
									secondPlayer
										? firstPlayer.expectedWeeklyPointTotal > secondPlayer.expectedWeeklyPointTotal
										: false
								}
							/>
						)}
					</div>
				)}
				{secondPlayer && (
					<div className="mt-4">
						<h2 className="text-lg font-semibold">Player Stats</h2>
						{secondPlayer.playerProfile.position === 'G' ? (
							<CompareGoalies
								player={secondPlayer}
								suggestedStart={
									firstPlayer
										? secondPlayer.expectedWeeklyPointTotal > firstPlayer.expectedWeeklyPointTotal
										: false
								}
								goalieStartsOverride={secondGoalieStarts}
								onGoalieStartsOverrideChange={setSecondGoalieStarts}
							/>
						) : (
							<CompareSkaters
								player={secondPlayer}
								suggestedStart={
									firstPlayer
										? secondPlayer.expectedWeeklyPointTotal > firstPlayer.expectedWeeklyPointTotal
										: false
								}
							/>
						)}
					</div>
				)}
			</div>
		</>
	)
}
