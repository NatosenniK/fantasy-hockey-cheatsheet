import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
	serverExternalPackages: ['bcrypt'],
	images: {
		remotePatterns: [
			{
				protocol: 'https',
				hostname: 'assets.nhle.com',
			},
		],
	},
}

export default nextConfig
