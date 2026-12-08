const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    externalDir: true,
    outputFileTracingRoot: path.join(__dirname, "../.."),
  },
  transpilePackages: ["@pt/email-engine"],
  async redirects() {
    return [
      { source: "/iron-acre", destination: "/", permanent: false },
      { source: "/admin/users", destination: "/admin/members", permanent: false },
      { source: "/api/recipe/list", destination: "/api/recipes/list", permanent: false },
    ];
  },
};

module.exports = nextConfig;
