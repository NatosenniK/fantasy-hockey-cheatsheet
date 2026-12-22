import { GameLogs, Games, PlayerProfile, SkaterRealtimeStats } from '../nhl/nhl-player.types'
import { LeagueTeamMetrics } from '../nhl/nhl-teams.types'
import { GameProjection, ProjectionBreakdown } from '@/app/lib/types/custom.types'
import { ScoringSettings } from '@/app/lib/config'

export interface ESPNCredentialsInput {
	leagueId?: string
	swid?: string
	espnS2?: string
	teamId?: number
	season?: number
	weekOffset?: number
}

export interface ESPNRosterPlayerRaw {
	espnPlayerId: number
	fullName: string
	firstName: string
	lastName: string
	proTeamAbbrev: string
	lineupSlotId: number
	slotLabel: string
	isStarter: boolean
	isBench: boolean
	isIR: boolean
	defaultPosition: string
	eligibleSlotIds: number[]
	injuryStatus: string
	injured: boolean
	keeperValue?: number
}

const RULED_OUT_STATUSES = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION'])

export function isESPNPlayerRuledOut(player: Pick<ESPNRosterPlayerRaw, 'isIR' | 'injuryStatus'>): boolean {
	return player.isIR || RULED_OUT_STATUSES.has(player.injuryStatus)
}

export interface ESPNTeamSummary {
	id: number
	name: string
	abbrev: string
	isMyTeam: boolean
	playoffSeed: number
	record?: {
		wins: number
		losses: number
		ties: number
		winPct: number
		gamesBack: number
		pointsFor: number
		pointsAgainst: number
		streakType: string
		streakLength: number
	}
}

export interface ProjectedRosterPlayer {
	espn: ESPNRosterPlayerRaw
	matched: boolean
	nhlPlayerId: number | null
	playerProfile: PlayerProfile | null
	games: Games
	remainingGames: Games
	recentPerformance: GameLogs
	realtimeStats: SkaterRealtimeStats | null
	actualWeekPoints: number
	completedGamesCount: number
	completedGamesProjected: number
	expectedWeeklyPointTotal: number
	remainingWeeklyPointTotal: number
	liveUpdatedProjection: number
	paceDelta: number | null
	hasBackToBack: boolean
	backToBackDates: string[]
	gameProjections: GameProjection[]
	remainingGameProjections: GameProjection[]
	projectionBreakdown: ProjectionBreakdown | null
}

export interface ProjectedTeamData {
	team: ESPNTeamSummary
	liveScore: number
	starterProjectedTotal: number
	starterRemainingProjected: number
	projectedFinalScore: number
	teamPaceDelta: number
	benchProjectedTotal: number
	starterExpectedGames: number
	starterRemainingExpectedGames: number
	starterSkaterGames: number
	starterGoalieStarts: number
	roster: ProjectedRosterPlayer[]
}

export interface ESPNMyTeamResponse {
	leagueName: string
	leagueId: string
	season: number
	matchupPeriodId: number
	currentMatchupPeriodId: number
	weekOffset: number
	weekRange: {
		startDateStr: string
		endDateStr: string
	}
	scoringPeriodId: number
	playoffTeamCount: number
	lineupSlotCounts: Record<number, number>
	teams: ESPNTeamSummary[]
	myTeam: ProjectedTeamData
	opponentTeam: ProjectedTeamData | null
	leagueScoringFromESPN: ScoringSettings | null
	leagueTeamMetrics: LeagueTeamMetrics
	usingEnvCredentials: boolean
}

export interface ESPNFreeAgentRaw {
	espnPlayerId: number
	fullName: string
	proTeamAbbrev: string
	defaultPosition: string
	positionGroup: 'F' | 'D' | 'G'
	availabilityStatus: 'FREEAGENT' | 'WAIVERS' | string
	injuryStatus: string
	percentOwned: number
	percentChange: number
}

export interface ProjectedFreeAgent {
	espn: ESPNFreeAgentRaw
	nhlPlayerId: number
	playerProfile: PlayerProfile
	recentPerformance: GameLogs
	realtimeStats: SkaterRealtimeStats | null
	nextWeekGames: Games
	nextWeekProjectedPoints: number
	nextWeekGameProjections: GameProjection[]
	hasBackToBackNextWeek: boolean
	projectionBreakdown: ProjectionBreakdown
	hotFormDelta: number
}

export interface ESPNFreeAgentsResponse {
	leagueId: string
	nextWeekRange: {
		startDateStr: string
		endDateStr: string
	}
	freeAgents: ProjectedFreeAgent[]
	leagueTeamMetrics: LeagueTeamMetrics
}
