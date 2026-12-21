'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { FEATURES } from '../lib/config'

const SessionContext = createContext({
	session: null,
	updateSession: async () => {},
})

export function SessionProvider({ children }: { children: React.ReactNode }) {
	const [session, setSession] = useState(null)

	const fetchSession = useCallback(async () => {
		if (!FEATURES.enableAuth) return
		try {
			const response = await fetch('/api/user/auth/session')
			if (!response.ok) return
			const data = await response.json()
			setSession(data.session)
		} catch (error) {
			console.error('Failed to fetch session:', error)
		}
	}, [])

	useEffect(() => {
		if (!FEATURES.enableAuth) return
		let cancelled = false

		fetch('/api/user/auth/session')
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => {
				if (!cancelled && data) {
					setSession(data.session)
				}
			})
			.catch((error) => {
				console.error('Failed to fetch session:', error)
			})

		return () => {
			cancelled = true
		}
	}, [])

	return (
		<SessionContext.Provider value={{ session, updateSession: fetchSession }}>{children}</SessionContext.Provider>
	)
}

export function useSession() {
	return useContext(SessionContext)
}
