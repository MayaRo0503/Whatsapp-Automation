/** @type {import('next').NextConfig} */

// Targets:
// - Local dev:   http://localhost:8080
// - Docker:      http://backend:8080   (service name מ-docker-compose)

const API_HOST_LOCAL = "http://localhost:8080";
const API_HOST_DOCKER = "http://backend:8080";

// Prefer explicit env var; fallback אוטומטי לפי משתנה "DOCKER"
const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ||
  (process.env.DOCKER ? API_HOST_DOCKER : API_HOST_LOCAL);

const nextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${API_BASE}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
