const EASTERN_TIMEZONE = 'America/New_York'

function formatDateKeyInTimeZone(date: Date, timeZone: string): string {
	// en-CA formats dates cleanly as YYYY-MM-DD
	return new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).format(date)
}

function addDaysToDateKey(dateKey: string, days: number): string {
	const [year, month, day] = dateKey.split('-').map(Number)
	const utcDate = new Date(Date.UTC(year, month - 1, day + days))
	return utcDate.toISOString().slice(0, 10)
}

class DateServicePrototype {
	getEasternDateKey(dateInput: Date | string = new Date()): string {
		const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
		return formatDateKeyInTimeZone(date, EASTERN_TIMEZONE)
	}

	getCurrentNHLSeason(dateInput: Date = new Date()): string {
		const [year, month] = this.getEasternDateKey(dateInput).split('-').map(Number)
		const startYear = month >= 9 ? year : year - 1
		return `${startYear}${startYear + 1}`
	}

	getWeekRange(weekOffset = 0): { startDate: Date; endDate: Date; startDateStr: string; endDateStr: string } {
		const todayEasternKey = this.getEasternDateKey(new Date())
		const [year, month, day] = todayEasternKey.split('-').map(Number)
		const todayCalendarUTC = new Date(Date.UTC(year, month - 1, day))
		const dayOfWeek = todayCalendarUTC.getUTCDay() // 0 = Sun, 1 = Mon, ...
		const daysSinceMonday = (dayOfWeek + 6) % 7

		const startDateStr = addDaysToDateKey(todayEasternKey, -daysSinceMonday + weekOffset * 7)
		const endDateStr = addDaysToDateKey(startDateStr, 6)

		const [sy, sm, sd] = startDateStr.split('-').map(Number)
		const [ey, em, ed] = endDateStr.split('-').map(Number)

		return {
			startDate: new Date(Date.UTC(sy, sm - 1, sd, 0, 0, 0, 0)),
			endDate: new Date(Date.UTC(ey, em - 1, ed, 23, 59, 59, 999)),
			startDateStr,
			endDateStr,
		}
	}

	getThisWeekRange(): { startDate: Date; endDate: Date; startDateStr: string; endDateStr: string } {
		return this.getWeekRange(0)
	}

	convertToReadableDateFromUTC(startTimeUTC: string): string {
		const utcDate = new Date(startTimeUTC)
		return new Intl.DateTimeFormat('en-US', {
			timeZone: EASTERN_TIMEZONE,
			year: 'numeric',
			month: 'long',
			day: 'numeric',
		}).format(utcDate)
	}

	convertToReadableDate(dateStr: string): string {
		const [year, month, day] = dateStr.split('-').map(Number)
		const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))

		return new Intl.DateTimeFormat('en-US', {
			timeZone: 'UTC',
			year: 'numeric',
			month: 'long',
			day: 'numeric',
		}).format(date)
	}
}

export const DateService = new DateServicePrototype()
