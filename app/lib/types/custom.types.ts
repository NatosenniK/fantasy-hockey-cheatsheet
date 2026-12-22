import {
	GameLogs,
	Games,
	PlayerProfile,
	PrevStats,
	SeasonTotals,
	SkaterRealtimeStats,
} from '../api/external/nhl/nhl-player.types'
import { LeagueTeamMetrics } from '../api/external/nhl/nhl-teams.types'

export interface GameProjection {
	gameId: string
	opponentAbbrev: string
	isHome: boolean
	projectedPoints: number
	matchupMultiplier: number
	matchupRating: 'Favorable' | 'Neutral' | 'Tough'
	matchupNote: string
	isCompleted?: boolean
}

export interface ProjectionBreakdown {
	seasonAvgPerGame: number
	recentAvgPerGame: number
	projectedPerGame: number
	teamGamesThisWeek: number
	projectedStarts?: number
	startShare?: number
	hasRealtimePeripherals?: boolean
	hitsPerGame?: number
	blocksPerGame?: number
	toiTrendPct?: number
	weightsUsed: {
		season: number
		recent: number
		career: number
	}
}

export interface SelectedPlayerDetails {
	playerProfile: PlayerProfile
	games: Games
	prevStats: PrevStats
	expectedWeeklyPointTotal: number
	weekProjections: SeasonTotals
	recentPerformance: GameLogs
	allCurrentSeasonLogs: GameLogs
	recentWindow: number
	realtimeStats: SkaterRealtimeStats | null
	leagueTeamMetrics: LeagueTeamMetrics
	gameProjections: GameProjection[]
	projectionBreakdown: ProjectionBreakdown
}

export interface TradeDetails {
	playerProfile: PlayerProfile
	realtimeStats?: SkaterRealtimeStats | null
}

export type TradeDetailsArray = TradeDetails[]
