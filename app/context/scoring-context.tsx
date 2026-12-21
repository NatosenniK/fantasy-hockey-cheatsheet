'use client'

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react'
import { DEFAULT_SCORING_SETTINGS, ScoringSettings } from '../lib/config'
import { GoalieSeasonTotals, SkaterSeasonTotals } from '../lib/api/external/nhl/nhl-player.types'
import { SelectedPlayerDetails } from '../lib/types/custom.types'
import { PlayerStatCalcUtil } from '../utils/calculate-stats.util'

const STORAGE_KEY = 'fhc-scoring-settings-v1'
const DEFAULT_JSON = JSON.stringify(DEFAULT_SCORING_SETTINGS)

let listeners: Array<() => void> = []

function subscribe(listener: () => void) {
	listeners = [...listeners, listener]
	const handleStorage = (e: StorageEvent) => {
		if (e.key === STORAGE_KEY) listener()
	}
	if (typeof window !== 'undefined') {
		window.addEventListener('storage', handleStorage)
	}
	return () => {
		listeners = listeners.filter((l) => l !== listener)
		if (typeof window !== 'undefined') {
			window.removeEventListener('storage', handleStorage)
		}
	}
}

function emitChange() {
	for (const listener of listeners) {
		listener()
	}
}

function getSnapshot(): string {
	if (typeof window === 'undefined') return DEFAULT_JSON
	return window.localStorage.getItem(STORAGE_KEY) || DEFAULT_JSON
}

function getServerSnapshot(): string {
	return DEFAULT_JSON
}

function parseScoring(raw: string): ScoringSettings {
	try {
		const parsed = JSON.parse(raw)
		return {
			skater: { ...DEFAULT_SCORING_SETTINGS.skater, ...(parsed?.skater ?? {}) },
			goalie: { ...DEFAULT_SCORING_SETTINGS.goalie, ...(parsed?.goalie ?? {}) },
		}
	} catch {
		return DEFAULT_SCORING_SETTINGS
	}
}

export function recalculatePlayerProjection(
	player: SelectedPlayerDetails,
	scoring: ScoringSettings,
	goalieStartsOverride?: number | null,
): SelectedPlayerDetails {
	const isFullSeasonWindow = player.recentWindow === 0

	if (player.playerProfile.position === 'G') {
		const calc = PlayerStatCalcUtil.calculateGoalie(
			player.playerProfile,
			player.games,
			player.prevStats as { [teamAbbrev: string]: GoalieSeasonTotals },
			player.recentPerformance,
			{
				leagueTeamMetrics: player.leagueTeamMetrics,
				scoring,
				startsOverride: goalieStartsOverride,
				isFullSeasonWindow,
			},
		)
		return {
			...player,
			expectedWeeklyPointTotal: calc.expectedWeeklyPointTotal,
			weekProjections: calc.weekProjections,
			gameProjections: calc.gameProjections,
			projectionBreakdown: calc.projectionBreakdown,
		}
	}

	const calc = PlayerStatCalcUtil.calculateSkater(
		player.playerProfile,
		player.games,
		player.prevStats as { [teamAbbrev: string]: SkaterSeasonTotals },
		player.recentPerformance,
		{
			realtimeStats: player.realtimeStats,
			leagueTeamMetrics: player.leagueTeamMetrics,
			scoring,
			isFullSeasonWindow,
		},
	)
	return {
		...player,
		expectedWeeklyPointTotal: calc.expectedWeeklyPointTotal,
		weekProjections: calc.weekProjections,
		gameProjections: calc.gameProjections,
		projectionBreakdown: calc.projectionBreakdown,
	}
}

interface ScoringContextValue {
	scoring: ScoringSettings
	isCustom: boolean
	updateScoring: (next: ScoringSettings) => void
	resetScoring: () => void
}

const ScoringContext = createContext<ScoringContextValue>({
	scoring: DEFAULT_SCORING_SETTINGS,
	isCustom: false,
	updateScoring: () => {},
	resetScoring: () => {},
})

export function ScoringProvider({ children }: { children: React.ReactNode }) {
	const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
	const scoring = useMemo(() => parseScoring(raw), [raw])
	const isCustom = raw !== DEFAULT_JSON

	const updateScoring = useCallback((next: ScoringSettings) => {
		if (typeof window !== 'undefined') {
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
			emitChange()
		}
	}, [])

	const resetScoring = useCallback(() => {
		if (typeof window !== 'undefined') {
			window.localStorage.removeItem(STORAGE_KEY)
			emitChange()
		}
	}, [])

	const value = useMemo(
		() => ({ scoring, isCustom, updateScoring, resetScoring }),
		[scoring, isCustom, updateScoring, resetScoring],
	)

	return <ScoringContext.Provider value={value}>{children}</ScoringContext.Provider>
}

export function useScoring() {
	return useContext(ScoringContext)
}
