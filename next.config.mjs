/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: ["@electric-sql/pglite", "pg"],
    outputFileTracingIncludes: { "/api/**/*": ["./data/**/*", "./lib/schema.sql"] },
  },
};
export default nextConfig;
