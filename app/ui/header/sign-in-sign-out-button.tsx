'use client'

import { useCallback, useEffect, useState } from 'react'
import { LoginButton, LogoutButton } from '../visuals/buttons'
import { FEATURES } from '@/app/lib/config'

export default function SignInSignOutSession() {
	const [session, setSession] = useState(null)

	const fetchSession = useCallback(async () => {
		if (!FEATURES.enableAuth) return
		const response = await fetch('/api/user/auth/session')
		if (!response.ok) return
		const data = await response.json()
		setSession(data.session)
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

	return session ? <LogoutButton onLogout={fetchSession} /> : <LoginButton />
}
