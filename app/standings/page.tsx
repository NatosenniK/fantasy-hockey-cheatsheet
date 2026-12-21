import { redirect } from 'next/navigation'

export default function StandingsRedirect() {
	redirect('/my-team?tab=standings')
}
