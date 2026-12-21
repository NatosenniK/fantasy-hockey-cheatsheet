'use client'

import { useEffect, useState } from 'react'
import { GeminiAPI } from '@/app/lib/api/external/gemini/gemini-ai.api'
import { FEATURES } from '@/app/lib/config'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'
import { GetPlayerStatsAgainstUpcomingOpponents } from '@/app/utils/fetch-player-stats-vs-upcoming-opps'

interface OutlookState {
	requestKey: string
	summary: string
	error: string | null
}

export function useFantasyOutlook(player: SelectedPlayerDetails | null) {
	const requestKey = player
		? `${player.playerProfile.playerId}-${player.recentPerformance.length}-${player.games.length}`
		: ''

	const [state, setState] = useState<OutlookState>({
		requestKey: '',
		summary: '',
		error: null,
	})

	useEffect(() => {
		if (!FEATURES.enableAI || !player) return

		let cancelled = false
		const statsVsUpcomingOpp = GetPlayerStatsAgainstUpcomingOpponents(
			player.games,
			player.prevStats,
			player.playerProfile,
		)

		GeminiAPI.fetchFantasyOutlook(player.playerProfile, player.recentPerformance, statsVsUpcomingOpp)
			.then((summary) => {
				if (!cancelled) {
					setState({ requestKey, summary, error: null })
				}
			})
			.catch((error) => {
				console.error('Error fetching fantasy outlook:', error)
				if (!cancelled) {
					setState({
						requestKey,
						summary: '',
						error: 'Unable to load AI fantasy outlook right now.',
					})
				}
			})

		return () => {
			cancelled = true
		}
	}, [player, requestKey])

	const isCurrent = state.requestKey === requestKey
	return {
		fantasyOutlook: isCurrent ? state.summary : '',
		fantasyOutlookError: isCurrent ? state.error : null,
	}
}
