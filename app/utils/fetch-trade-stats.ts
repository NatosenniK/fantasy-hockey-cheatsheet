import { NHLPlayerAPI } from '../lib/api/external/nhl/nhl-player.api'

export async function FetchTradeStats(playerId: number) {
	const playerProfile = await NHLPlayerAPI.fetchPlayerStats(playerId)
	const realtimeStats =
		playerProfile.position === 'G' ? null : await NHLPlayerAPI.fetchSkaterRealtimeStats(playerId)

	return {
		playerProfile,
		realtimeStats,
	}
}
