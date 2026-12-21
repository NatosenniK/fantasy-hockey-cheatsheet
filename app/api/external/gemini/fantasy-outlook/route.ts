import { SeasonTotals } from '@/app/lib/api/external/nhl/nhl-player.types'
import { generateGeminiContent, getFullPositionName } from '@/app/lib/api/external/gemini/gemini-server'
import { FEATURES } from '@/app/lib/config'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
	if (!FEATURES.enableAI) {
		return NextResponse.json({ success: false, error: 'AI summaries are disabled' }, { status: 503 })
	}

	try {
		const body = await request.json()
		const { playerProfile, recentPerformance, statsVsUpcomingOpp } = body

		const statsSummary = (statsVsUpcomingOpp ?? [])
			.map(
				({ opponent, stats }: { opponent: string; stats: SeasonTotals }) =>
					`${opponent}: ${Object.entries(stats)
						.map(([key, value]) => `${key}: ${value}`)
						.join(', ')}`,
			)
			.join('; ')

		const position = getFullPositionName(playerProfile.position)
		const teamName =
			typeof playerProfile.fullTeamName === 'string'
				? playerProfile.fullTeamName
				: playerProfile.fullTeamName?.default || playerProfile.currentTeamAbbrev

		const positionSpecificInsights =
			position === 'Goalie'
				? 'Focus on save percentage, goals against average, and recent win-loss record. Highlight strong upcoming matchups or trends in workload (e.g., consecutive starts).'
				: 'Focus on goals, assists, points, and power-play production. Highlight consistent scoring trends or favorable upcoming matchups.'

		const prompt =
			`Analyze the fantasy hockey performance of ${playerProfile.firstName.default} ${playerProfile.lastName.default}, a ${position} for the ${teamName} over the last ${recentPerformance.length} games. ` +
			`Use the following game logs: ${JSON.stringify(recentPerformance)}. ` +
			`${positionSpecificInsights} Avoid overly focusing on minor game-to-game variations (do not use the word inconsistent) if the player's overall production remains strong. ` +
			`Here are their career stats vs their upcoming opponents: ${statsSummary}. ` +
			`Provide 1-2 actionable insights in a concise one paragraph plain-text format (no HTML or markdown) in less than 80 words.`

		const aiSummary = await generateGeminiContent(prompt)
		return NextResponse.json({ success: true, summary: aiSummary })
	} catch (error) {
		console.error('Error in Gemini fantasy-outlook route:', error)
		return NextResponse.json(
			{ success: false, error: error instanceof Error ? error.message : 'Failed to generate outlook' },
			{ status: 500 },
		)
	}
}
