/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    const backendUrl = process.env.BACKEND_URL

    if (!backendUrl) {
      return []
    }

    const normalizedBackendUrl = backendUrl.replace(/\/$/, '')

    return [
      {
        source: '/api/:path*',
        destination: `${normalizedBackendUrl}/:path*`,
      },
    ]
  },
}

module.exports = nextConfig
