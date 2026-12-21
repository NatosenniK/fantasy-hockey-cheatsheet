import { neon } from '@neondatabase/serverless'
import { User } from './api/user/user.types'

export function getSql() {
	const databaseUrl = process.env.DATABASE_URL
	if (!databaseUrl) {
		throw new Error('DATABASE_URL environment variable is not configured.')
	}
	return neon(databaseUrl)
}

export async function getUser(email: string): Promise<User | undefined> {
	try {
		const sql = getSql()
		const result = await sql`SELECT * FROM "user" WHERE email=${email}`
		return result[0] as User
	} catch (error) {
		console.error('Failed to fetch user:', error)
		throw new Error('Failed to fetch user.')
	}
}
