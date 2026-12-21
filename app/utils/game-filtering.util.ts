import { GameLogs, Games } from '../lib/api/external/nhl/nhl-player.types'
import { DateService } from './date.util'

class GameFilteringPrototype {
	filterGamesForWeek(games: Games): Games {
		const { startDateStr, endDateStr } = DateService.getThisWeekRange()

		return games.filter((game) => {
			const easternGameDate = game.startTimeUTC
				? DateService.getEasternDateKey(game.startTimeUTC)
				: game.gameDate
			return easternGameDate >= startDateStr && easternGameDate <= endDateStr
		})
	}

	excludeGamesFromThisWeek(gameLogs: GameLogs): GameLogs {
		const { startDateStr } = DateService.getThisWeekRange()

		return gameLogs.filter((gameLog) => {
			return gameLog.gameDate < startDateStr
		})
	}
}

export const GameFilteringService = new GameFilteringPrototype()
