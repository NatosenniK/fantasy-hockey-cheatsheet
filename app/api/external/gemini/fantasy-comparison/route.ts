import { SeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'
import { generateGeminiContent, getFullPositionName } from '@/app/lib/api/external/gemini/gemini-server'
import { FEATURES } from '@/app/lib/config'
import { NextResponse } from 'next/server'

function formatOppSummary(statsVsUpcomingOpp: { opponent: string; stats: SeasonTotals }[] = []): string {
	return statsVsUpcomingOpp
		.map(
			({ opponent, stats }) =>
				`${opponent}: ${Object.entries(stats)
					.map(([key, value]) => `${key}: ${value}`)
					.join(', ')}`,
		)
		.join('; ')
}

export async function POST(request: Request) {
	if (!FEATURES.enableAI) {
		return NextResponse.json({ success: false, error: 'AI summaries are disabled' }, { status: 503 })
	}

	try {
		const body = await request.json()
		const {
			playerProfileOne,
			recentPerformanceOne,
			statsVsUpcomingOppOne,
			playerProfileTwo,
			recentPerformanceTwo,
			statsVsUpcomingOppTwo,
		} = body

		const positionOne = getFullPositionName(playerProfileOne.position)
		const positionTwo = getFullPositionName(playerProfileTwo.position)

		const teamOne =
			typeof playerProfileOne.fullTeamName === 'string'
				? playerProfileOne.fullTeamName
				: playerProfileOne.fullTeamName?.default || playerProfileOne.currentTeamAbbrev
		const teamTwo =
			typeof playerProfileTwo.fullTeamName === 'string'
				? playerProfileTwo.fullTeamName
				: playerProfileTwo.fullTeamName?.default || playerProfileTwo.currentTeamAbbrev

		const positionInsights = {
			Goalie: 'Focus on save percentage, goals against average, and recent win-loss record. Highlight strong upcoming matchups or trends in workload.',
			Skater: 'Focus on goals, assists, points, and power-play production. Highlight consistent scoring trends or favorable upcoming matchups.',
		}

		const prompt =
			`Compare two fantasy hockey players for this week.\n` +
			`Player 1: ${playerProfileOne.firstName.default} ${playerProfileOne.lastName.default} (${positionOne}, ${teamOne}). ` +
			`Last ${recentPerformanceOne.length} games: ${JSON.stringify(recentPerformanceOne)}. ` +
			`Career stats vs upcoming opponents: ${formatOppSummary(statsVsUpcomingOppOne)}. ` +
			`${positionOne === 'Goalie' ? positionInsights.Goalie : positionInsights.Skater}\n` +
			`Player 2: ${playerProfileTwo.firstName.default} ${playerProfileTwo.lastName.default} (${positionTwo}, ${teamTwo}). ` +
			`Last ${recentPerformanceTwo.length} games: ${JSON.stringify(recentPerformanceTwo)}. ` +
			`Career stats vs upcoming opponents: ${formatOppSummary(statsVsUpcomingOppTwo)}. ` +
			`${positionTwo === 'Goalie' ? positionInsights.Goalie : positionInsights.Skater}\n` +
			`Avoid overly focusing on minor game-to-game variations (do not use the word inconsistent). ` +
			`Provide 1-2 actionable insights in a concise one paragraph plain-text format (no HTML or markdown) in less than 80 words on which player would be better to start.`

		const aiSummary = await generateGeminiContent(prompt)
		return NextResponse.json({ success: true, summary: aiSummary })
	} catch (error) {
		console.error('Error in Gemini fantasy-comparison route:', error)
		return NextResponse.json(
			{ success: false, error: error instanceof Error ? error.message : 'Failed to generate comparison' },
			{ status: 500 },
		)
	}
}
