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
	gamesPlayed: number
	shotsPerGame: number | null
	shootingPct: number | null
	shootingPctDelta: number | null
	playoffGamesTotal: number
	playoffGamesByRound: Record<number, number>
	playoffBackToBacks: number
	playoffScheduleGrade: PlayoffScheduleGrade
	projectedPlayoffPoints: number
	signal: TradeSignalType
	signalReasons: string[]
	buyLowScore: number
}

export interface ESPNFreeAgentsResponse {
	leagueId: string
	nextWeekRange: {
		startDateStr: string
		endDateStr: string
	}
	playoffRounds: PlayoffRoundInfo[]
	freeAgents: ProjectedFreeAgent[]
	leagueTeamMetrics: LeagueTeamMetrics
}

export interface PlayoffWeekInfo {
	id: string
	roundNumber: number
	roundLabel: string
	weekInRound: number
	shortLabel: string
	startDateStr: string
	endDateStr: string
}

export interface PlayoffRoundInfo {
	roundNumber: number
	label: string
	matchupPeriodId: number
	startDateStr: string
	endDateStr: string
	weeks: PlayoffWeekInfo[]
}

export type PlayoffScheduleGrade = 'A+' | 'A' | 'B' | 'C' | 'D'

export interface NHLTeamPlayoffSchedule {
	teamAbbrev: string
	teamLogo: string
	gamesByWeek: Record<string, number>
	gamesByRound: Record<number, number>
	totalPlayoffGames: number
	lightNightGames: number
	backToBackCount: number
	grade: PlayoffScheduleGrade
}

export type TradeSignalType = 'buy-low' | 'sell-high' | 'playoff-gem' | 'playoff-fade' | 'neutral'

export interface PlayoffRosterPlayerInsight {
	espnPlayerId: number
	nhlPlayerId: number | null
	fullName: string
	teamAbbrev: string
	teamLogo: string
	headshot: string | null
	defaultPosition: string
	positionGroup: 'F' | 'D' | 'G'
	slotLabel: string
	injuryStatus: string
	keeperValue?: number
	ownerTeamId: number
	ownerTeamName: string
	ownerTeamAbbrev: string
	ownerPlayoffSeed: number
	ownerRecord: string
	isOnMyTeam: boolean
	isOwnerOutOfPlayoffs: boolean
	gamesByWeek: Record<string, number>
	gamesByRound: Record<number, number>
	totalPlayoffGames: number
	playoffExpectedGames: number
	playoffBackToBacks: number
	scheduleGrade: PlayoffScheduleGrade
	seasonAvgPerGame: number
	recentAvgPerGame: number | null
	projectedPerGame: number
	projectedPlayoffPoints: number
	gamesPlayed: number
	shotsPerGame: number | null
	shootingPct: number | null
	shootingPctDelta: number | null
	recentFormDelta: number | null
	signal: TradeSignalType
	signalReasons: string[]
	tradeTargetScore: number
}

export interface ESPNPlayoffOutlookResponse {
	leagueId: string
	leagueName: string
	season: number
	playoffTeamCount: number
	myTeamId: number
	myTeamName: string
	rounds: PlayoffRoundInfo[]
	weeks: PlayoffWeekInfo[]
	teamSchedules: NHLTeamPlayoffSchedule[]
	myRosterOutlook: PlayoffRosterPlayerInsight[]
	tradeTargets: PlayoffRosterPlayerInsight[]
}
