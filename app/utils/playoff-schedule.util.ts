import { ESPN_PRO_TEAM_TO_NHL_ABBREV } from '@/app/lib/api/external/espn/espn.api'
import {
	NHLTeamPlayoffSchedule,
	PlayoffRoundInfo,
	PlayoffScheduleGrade,
	PlayoffWeekInfo,
} from '@/app/lib/api/external/espn/espn.types'
import { fetchScheduleByDateRange } from '@/app/lib/api/external/nhl/nhl-league-bulk.api'
import { Games } from '@/app/lib/api/external/nhl/nhl-player.types'
import { DateService } from '@/app/utils/date.util'

export const ALL_NHL_TEAMS = Array.from(
	new Set(Object.values(ESPN_PRO_TEAM_TO_NHL_ABBREV).filter((t) => t && t !== 'FA')),
).sort()

function addDays(dateStr: string, days: number): string {
	const [y, m, d] = dateStr.split('-').map(Number)
	const dt = new Date(Date.UTC(y, m - 1, d + days))
	return dt.toISOString().slice(0, 10)
}

function getDayOfWeekUTC(dateStr: string): number {
	const [y, m, d] = dateStr.split('-').map(Number)
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = Sun, 1 = Mon
}

export function buildPlayoffRounds(params: {
	scoringPeriodId: number
	finalScoringPeriod: number
	matchupPeriodCount: number
	playoffMatchupPeriodLength: number
	playoffTeamCount: number
	matchupPeriods: Record<string, number[]>
}): { rounds: PlayoffRoundInfo[]; weeks: PlayoffWeekInfo[] } {
	const {
		scoringPeriodId,
		finalScoringPeriod,
		matchupPeriodCount,
		playoffMatchupPeriodLength,
		playoffTeamCount,
		matchupPeriods,
	} = params

	const todayKey = DateService.getEasternDateKey(new Date())
	const daysRemaining = Math.max(0, finalScoringPeriod - scoringPeriodId)
	let finalDateStr = addDays(todayKey, daysRemaining)

	const dow = getDayOfWeekUTC(finalDateStr)
	if (dow !== 0) {
		finalDateStr = addDays(finalDateStr, 7 - dow)
	}

	const playoffPeriodEntries = Object.entries(matchupPeriods)
		.map(([k, arr]) => ({ periodId: Number(k), weekCount: Array.isArray(arr) && arr.length > 0 ? arr.length : 1 }))
		.filter((e) => !Number.isNaN(e.periodId) && e.periodId > matchupPeriodCount)
		.sort((a, b) => a.periodId - b.periodId)

	const roundSpecs =
		playoffPeriodEntries.length > 0
			? playoffPeriodEntries
			: Array.from(
					{ length: Math.max(1, Math.ceil(Math.log2(Math.max(2, playoffTeamCount)))) },
					(_, i) => ({
						periodId: matchupPeriodCount + i + 1,
						weekCount: Math.max(1, playoffMatchupPeriodLength),
					}),
				)

	const totalWeeks = roundSpecs.reduce((sum, r) => sum + r.weekCount, 0)
	const firstMondayStr = addDays(finalDateStr, -(totalWeeks * 7 - 1))

	const getRoundLabel = (roundIndex: number, totalRounds: number) => {
		if (totalRounds === 2) return roundIndex === 0 ? 'Semifinals' : 'Championship'
		if (totalRounds === 3)
			return roundIndex === 0 ? 'Quarterfinals' : roundIndex === 1 ? 'Semifinals' : 'Championship'
		return roundIndex === totalRounds - 1 ? 'Championship' : `Round ${roundIndex + 1}`
	}

	const rounds: PlayoffRoundInfo[] = []
	const weeks: PlayoffWeekInfo[] = []
	let weekCursor = 0

	roundSpecs.forEach((spec, idx) => {
		const roundNumber = idx + 1
		const roundLabel = getRoundLabel(idx, roundSpecs.length)
		const roundWeeks: PlayoffWeekInfo[] = []

		for (let w = 1; w <= spec.weekCount; w++) {
			const startDateStr = addDays(firstMondayStr, weekCursor * 7)
			const endDateStr = addDays(startDateStr, 6)
			const weekInfo: PlayoffWeekInfo = {
				id: `r${roundNumber}w${w}`,
				roundNumber,
				roundLabel,
				weekInRound: w,
				shortLabel: spec.weekCount > 1 ? `R${roundNumber} W${w}` : `R${roundNumber}`,
				startDateStr,
				endDateStr,
			}
			roundWeeks.push(weekInfo)
			weeks.push(weekInfo)
			weekCursor++
		}

		rounds.push({
			roundNumber,
			label: roundLabel,
			matchupPeriodId: spec.periodId,
			startDateStr: roundWeeks[0]?.startDateStr ?? firstMondayStr,
			endDateStr: roundWeeks[roundWeeks.length - 1]?.endDateStr ?? finalDateStr,
			weeks: roundWeeks,
		})
	})

	return { rounds, weeks }
}

export function countBackToBacks(dateKeys: string[]): number {
	const uniqueSorted = Array.from(new Set(dateKeys)).sort()
	let b2b = 0
	for (let i = 1; i < uniqueSorted.length; i++) {
		const [y1, m1, d1] = uniqueSorted[i - 1].split('-').map(Number)
		const [y2, m2, d2] = uniqueSorted[i].split('-').map(Number)
		const diffDays = Math.round(
			(Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / (24 * 60 * 60 * 1000),
		)
		if (diffDays === 1) b2b++
	}
	return b2b
}

export function gradePlayoffSchedule(totalGames: number, weekCount: number): PlayoffScheduleGrade {
	const avgPerWeek = weekCount > 0 ? totalGames / weekCount : 0
	if (avgPerWeek >= 3.75) return 'A+'
	if (avgPerWeek >= 3.5) return 'A'
	if (avgPerWeek >= 3.25) return 'B'
	if (avgPerWeek >= 3.0) return 'C'
	return 'D'
}

export async function fetchNHLPlayoffSchedules(weeks: PlayoffWeekInfo[]): Promise<{
	scheduleByTeamMap: Map<string, NHLTeamPlayoffSchedule>
	allPlayoffGamesByTeam: Map<string, Games>
}> {
	const weekScheduleMaps = await Promise.all(
		weeks.map((w) => fetchScheduleByDateRange(w.startDateStr, w.endDateStr)),
	)

	const gamesPerDate = new Map<string, Set<string>>()
	for (const weekMap of weekScheduleMaps) {
		for (const games of weekMap.values()) {
			for (const g of games) {
				const set = gamesPerDate.get(g.gameDate) ?? new Set<string>()
				set.add(String(g.id))
				gamesPerDate.set(g.gameDate, set)
			}
		}
	}

	const scheduleByTeamMap = new Map<string, NHLTeamPlayoffSchedule>()
	const allPlayoffGamesByTeam = new Map<string, Games>()

	for (const teamAbbrev of ALL_NHL_TEAMS) {
		const gamesByWeek: Record<string, number> = {}
		const gamesByRound: Record<number, number> = {}
		const teamGames: Games = []
		let totalPlayoffGames = 0
		let lightNightGames = 0

		weeks.forEach((week, idx) => {
			const weekGames = weekScheduleMaps[idx].get(teamAbbrev) ?? []
			gamesByWeek[week.id] = weekGames.length
			gamesByRound[week.roundNumber] = (gamesByRound[week.roundNumber] ?? 0) + weekGames.length
			totalPlayoffGames += weekGames.length
			teamGames.push(...weekGames)

			for (const g of weekGames) {
				const slateSize = gamesPerDate.get(g.gameDate)?.size ?? 8
				if (slateSize <= 6) {
					lightNightGames++
				}
			}
		})

		const backToBackCount = countBackToBacks(teamGames.map((g) => g.gameDate))
		const grade = gradePlayoffSchedule(totalPlayoffGames, weeks.length)

		scheduleByTeamMap.set(teamAbbrev, {
			teamAbbrev,
			teamLogo: `https://assets.nhle.com/logos/nhl/svg/${teamAbbrev}_light.svg`,
			gamesByWeek,
			gamesByRound,
			totalPlayoffGames,
			lightNightGames,
			backToBackCount,
			grade,
		})
		allPlayoffGamesByTeam.set(teamAbbrev, teamGames)
	}

	return { scheduleByTeamMap, allPlayoffGamesByTeam }
}
