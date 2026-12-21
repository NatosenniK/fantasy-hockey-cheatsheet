import MyTeamDashboard from '../ui/my-team/my-team-dashboard'

export default function MyTeamPage() {
	return (
		<div className="mt-6 pb-12">
			<main className="flex flex-col gap-6 items-center sm:items-start">
				<div className="w-full">
					<MyTeamDashboard />
				</div>
			</main>
		</div>
	)
}
