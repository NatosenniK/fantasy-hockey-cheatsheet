import { FEATURES } from '@/app/lib/config'

export function getFullPositionName(positionCode: string): string {
	switch (positionCode) {
		case 'L':
			return 'Left Wing'
		case 'C':
			return 'Center'
		case 'R':
			return 'Right Wing'
		case 'D':
			return 'Defenseman'
		case 'G':
			return 'Goalie'
		default:
			return 'Unknown Position'
	}
}

export async function generateGeminiContent(
	promptText: string,
	options?: { jsonResponse?: boolean },
): Promise<string> {
	if (!FEATURES.enableAI) {
		throw new Error('AI summaries are currently disabled.')
	}

	const apiKey = process.env.GEMINI_API_KEY
	const proxyUrl = process.env.GEMINI_PROXY_URL
	const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'

	if (!apiKey && !proxyUrl) {
		throw new Error('Missing GEMINI_API_KEY or GEMINI_PROXY_URL environment variable.')
	}

	const requestBody: Record<string, unknown> = {
		contents: [
			{
				parts: [{ text: promptText }],
			},
		],
	}

	if (options?.jsonResponse) {
		requestBody.generationConfig = {
			response_mime_type: 'application/json',
		}
	}

	const url = apiKey
		? `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
		: (proxyUrl as string)

	const response = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(requestBody),
	})

	if (!response.ok) {
		throw new Error(`Gemini API returned status ${response.status}`)
	}

	const responseData = await response.json()
	return responseData.candidates?.[0]?.content?.parts?.[0]?.text || 'No content available'
}
