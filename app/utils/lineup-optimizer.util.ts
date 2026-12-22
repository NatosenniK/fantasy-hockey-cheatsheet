import { ProjectedRosterPlayer, isESPNPlayerRuledOut } from '@/app/lib/api/external/espn/espn.types'
import { RoundingService } from './rounding-util'

export interface LineupSwapRecommendation {
	startPlayer: ProjectedRosterPlayer
	benchPlayer: ProjectedRosterPlayer
	slotGroup: 'F' | 'D' | 'UTIL' | 'G'
	pointGain: number
}

export interface OptimalLineupResult {
	optimalStarterIds: Set<number>
	assignedSlotByPlayerId: Map<number, string>
	currentTotal: number
	optimalTotal: number
	potentialGain: number
	optimalExpectedGames: number
	optimalSkaterGames: number
	optimalGoalieStarts: number
	swaps: LineupSwapRecommendation[]
}

export function computeOptimalLineup(
	roster: ProjectedRosterPlayer[],
	lineupSlotCounts: Record<number, number>,
): OptimalLineupResult {
	// Default fallback matches standard ESPN F/D/UTIL/G leagues if slot counts unavailable
	const numC = lineupSlotCounts[0] ?? 0
	const numLW = lineupSlotCounts[1] ?? 0
	const numRW = lineupSlotCounts[2] ?? 0
	const numF = lineupSlotCounts[3] ?? (numC + numLW + numRW === 0 ? 6 : 0)
	const numD = lineupSlotCounts[4] ?? 4
	const numG = lineupSlotCounts[5] ?? 2
	const numUTIL = lineupSlotCounts[6] ?? 1

	const activePool = roster.filter((p) => p.matched && !isESPNPlayerRuledOut(p.espn))
	const sortedByProj = [...activePool].sort((a, b) => b.expectedWeeklyPointTotal - a.expectedWeeklyPointTotal)

	const optimalStarterIds = new Set<number>()
	const assignedSlotByPlayerId = new Map<number, string>()

	const pickPlayers = (count: number, slotLabel: string, predicate: (p: ProjectedRosterPlayer) => boolean) => {
		let picked = 0
		for (const p of sortedByProj) {
			if (picked >= count) break
			if (optimalStarterIds.has(p.espn.espnPlayerId)) continue
			if (!predicate(p)) continue
			optimalStarterIds.add(p.espn.espnPlayerId)
			assignedSlotByPlayerId.set(p.espn.espnPlayerId, slotLabel)
			picked++
		}
	}

	const isGoalie = (p: ProjectedRosterPlayer) => p.espn.defaultPosition === 'G' || p.playerProfile?.position === 'G'
	const isDefense = (p: ProjectedRosterPlayer) =>
		p.espn.defaultPosition === 'D' || p.espn.eligibleSlotIds.includes(4)
	const isForward = (p: ProjectedRosterPlayer) =>
		!isGoalie(p) &&
		(p.espn.eligibleSlotIds.includes(3) || ['C', 'LW', 'RW', 'F'].includes(p.espn.defaultPosition))

	// 1. Fill Goalies
	pickPlayers(numG, 'G', isGoalie)

	// 2. Fill Positional Forwards if league uses C / LW / RW
	if (numC > 0) pickPlayers(numC, 'C', (p) => !isGoalie(p) && p.espn.eligibleSlotIds.includes(0))
	if (numLW > 0) pickPlayers(numLW, 'LW', (p) => !isGoalie(p) && p.espn.eligibleSlotIds.includes(1))
	if (numRW > 0) pickPlayers(numRW, 'RW', (p) => !isGoalie(p) && p.espn.eligibleSlotIds.includes(2))

	// 3. Fill Flex Forwards (F) & Defense (D)
	if (numF > 0) pickPlayers(numF, 'F', isForward)
	if (numD > 0) pickPlayers(numD, 'D', isDefense)

	// 4. Fill UTIL with highest remaining skater (F or D)
	if (numUTIL > 0) pickPlayers(numUTIL, 'UTIL', (p) => !isGoalie(p))

	// Compute totals & expected games
	let currentTotal = 0
	let optimalTotal = 0
	let optimalExpectedGames = 0
	let optimalSkaterGames = 0
	let optimalGoalieStarts = 0

	for (const p of roster) {
		if (p.espn.isStarter) {
			currentTotal += p.expectedWeeklyPointTotal
		}
		if (optimalStarterIds.has(p.espn.espnPlayerId)) {
			optimalTotal += p.expectedWeeklyPointTotal
			const goalie = isGoalie(p)
			const gp = goalie ? (p.projectionBreakdown?.projectedStarts ?? p.games.length) : p.games.length
			optimalExpectedGames += gp
			if (goalie) optimalGoalieStarts += gp
			else optimalSkaterGames += gp
		}
	}

	// Build paired swaps: players promoted from Bench -> Optimal vs current Starters demoted -> Bench
	const promoted = roster
		.filter((p) => !p.espn.isStarter && optimalStarterIds.has(p.espn.espnPlayerId))
		.sort((a, b) => b.expectedWeeklyPointTotal - a.expectedWeeklyPointTotal)

	const demoted = roster
		.filter((p) => p.espn.isStarter && !optimalStarterIds.has(p.espn.espnPlayerId))
		.sort((a, b) => a.expectedWeeklyPointTotal - b.expectedWeeklyPointTotal)

	const swaps: LineupSwapRecommendation[] = []
	const usedDemoted = new Set<number>()

	for (const startPlayer of promoted) {
		const promotedIsG = isGoalie(startPlayer)
		const promotedIsD = isDefense(startPlayer)

		// Pair with matching position first (G<->G, D<->D, F<->F), else any skater via UTIL
		const match =
			demoted.find(
				(d) =>
					!usedDemoted.has(d.espn.espnPlayerId) &&
					isGoalie(d) === promotedIsG &&
					isDefense(d) === promotedIsD,
			) ||
			demoted.find((d) => !usedDemoted.has(d.espn.espnPlayerId) && isGoalie(d) === promotedIsG)

		if (match) {
			usedDemoted.add(match.espn.espnPlayerId)
			const slotGroup: 'F' | 'D' | 'UTIL' | 'G' = promotedIsG
				? 'G'
				: promotedIsD && isDefense(match)
					? 'D'
					: !promotedIsD && !isDefense(match)
						? 'F'
						: 'UTIL'

			swaps.push({
				startPlayer,
				benchPlayer: match,
				slotGroup,
				pointGain: RoundingService.roundToDecimal(
					startPlayer.expectedWeeklyPointTotal - match.expectedWeeklyPointTotal,
					2,
				),
			})
		}
	}

	const roundedCurrent = RoundingService.roundToDecimal(currentTotal, 2)
	const roundedOptimal = RoundingService.roundToDecimal(optimalTotal, 2)

	return {
		optimalStarterIds,
		assignedSlotByPlayerId,
		currentTotal: roundedCurrent,
		optimalTotal: roundedOptimal,
		potentialGain: RoundingService.roundToDecimal(Math.max(0, roundedOptimal - roundedCurrent), 2),
		optimalExpectedGames: RoundingService.roundToDecimal(optimalExpectedGames, 1),
		optimalSkaterGames: RoundingService.roundToDecimal(optimalSkaterGames, 1),
		optimalGoalieStarts: RoundingService.roundToDecimal(optimalGoalieStarts, 1),
		swaps,
	}
}
