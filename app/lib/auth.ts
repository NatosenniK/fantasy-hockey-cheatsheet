'use server'

import { JWTPayload, SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { SessionPayload } from './api/user/user.types'

const SESSION_DURATION_MS = 60 * 60 * 1000 // 1 hour

function getSecretKey(): Uint8Array {
	const secret = process.env.JWT_SECRET
	if (!secret) {
		if (process.env.NODE_ENV === 'production') {
			throw new Error('JWT_SECRET environment variable is required in production.')
		}
		return new TextEncoder().encode('dev-only-insecure-secret-change-me')
	}
	return new TextEncoder().encode(secret)
}

export async function encrypt(payload: JWTPayload) {
	return await new SignJWT(payload)
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuedAt()
		.setExpirationTime('1h')
		.sign(getSecretKey())
}

export async function decrypt(input: string): Promise<SessionPayload> {
	const { payload } = await jwtVerify(input, getSecretKey(), {
		algorithms: ['HS256'],
	})
	return payload as SessionPayload
}

export async function logout() {
	const cookiesObj = await cookies()
	cookiesObj.set('session', '', {
		expires: new Date(0),
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		path: '/',
	})
}

export async function getSession() {
	const cookiesObj = await cookies()
	const session = cookiesObj.get('session')?.value
	if (!session) return null
	try {
		return await decrypt(session)
	} catch {
		return null
	}
}

export async function updateSession(request: NextRequest) {
	const session = request.cookies.get('session')?.value
	if (!session) return

	try {
		const parsed = await decrypt(session)
		const expiresAt = new Date(Date.now() + SESSION_DURATION_MS)
		parsed.expires = expiresAt.toISOString()

		const res = NextResponse.next()
		res.cookies.set({
			name: 'session',
			value: await encrypt(parsed),
			httpOnly: true,
			sameSite: 'lax',
			secure: process.env.NODE_ENV === 'production',
			path: '/',
			expires: expiresAt,
		})

		return res
	} catch {
		return
	}
}
