import { PlayerProfile } from '@/app/lib/api/external/nhl/nhl-player.types'
import { generateGeminiContent } from '@/app/lib/api/external/gemini/gemini-server'
import { FEATURES, SCORING_WEIGHTS } from '@/app/lib/config'
import { NextResponse } from 'next/server'

type PlayerTrade = {
	name: string
	team: string
	position: string
	seasonStats: Record<string, unknown>
}

export async function POST(request: Request) {
	if (!FEATURES.enableAI) {
		return NextResponse.json({ success: false, error: 'AI summaries are disabled' }, { status: 503 })
	}

	try {
		const body = await request.json()
		const { alphaTrade, betaTrade } = body

		function parseTrade(trade: Array<PlayerProfile>): Array<PlayerTrade> {
			return trade.map((player) => {
				const { firstName, lastName, teamCommonName, position, featuredStats } = player
				return {
					name: `${firstName.default} ${lastName.default}`,
					team: teamCommonName?.default || player.currentTeamAbbrev,
					position,
					seasonStats: featuredStats?.regularSeason?.subSeason ?? {},
				}
			})
		}

		const formattedAlphaTrade = parseTrade(alphaTrade)
		const formattedBetaTrade = parseTrade(betaTrade)

		const sw = SCORING_WEIGHTS.skater
		const gw = SCORING_WEIGHTS.goalie

		const leagueRules = `
Position Starters Maximums: Forward (F) 6, Defense (D) 4, Utility (UTIL) 1, Goalie (G) 2 (max 4), Bench (BE) 7, IR 2.
Scoring:
Skaters - G: ${sw.goal}, A: ${sw.assist}, +/-: ${sw.plusMinus}, PIM: ${sw.pim}, PPP: ${sw.powerPlayPoint}, SHG: ${sw.shorthandedGoal}, SHA: ${sw.shorthandedAssist}, SOG: ${sw.shot}, Defensemen Points Bonus: +${sw.defensemanPointBonus}.
Goaltenders - W: ${gw.win}, GA: ${gw.goalsAgainst}, SV: ${gw.save}, SO: ${gw.shutout}, OTL: ${gw.otLoss}.`

		const prompt =
			`Analyze the following fantasy hockey trade and determine which side is preferable. Consider the following league rules and scoring system:\n${leagueRules}\n\n` +
			`This is a keeper league where high-end experienced players cost more money. Players averaging over a point per game can cost $30+ with a league budget of $200, and top-tier players often exceed $40.\n\n` +
			`Outgoing players: ${formattedAlphaTrade.map((p) => `${p.name} (${p.team}, ${p.position}) - stats: ${JSON.stringify(p.seasonStats)}`).join('; ')}.\n` +
			`Incoming players: ${formattedBetaTrade.map((p) => `${p.name} (${p.team}, ${p.position}) - stats: ${JSON.stringify(p.seasonStats)}`).join('; ')}.\n\n` +
			`Provide a concise, one-paragraph plain-text explanation of your choice (no bold, italic, or HTML). ` +
			`Output only a JSON object with keys "tradeAnalysis" (string) and "preferredSide" ("outgoing", "incoming", or "indeterminate").`

		const aiSummary = await generateGeminiContent(prompt, { jsonResponse: true })
		return NextResponse.json({ success: true, summary: aiSummary })
	} catch (error) {
		console.error('Error in Gemini trade-analyzer route:', error)
		return NextResponse.json(
			{ success: false, error: error instanceof Error ? error.message : 'Failed to analyze trade' },
			{ status: 500 },
		)
	}
}
