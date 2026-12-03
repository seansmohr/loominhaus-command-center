import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The command center is a signed-in dashboard. Every page reads the
  // session and Postgres, so the static shell from Cache Components does
  // not fit this app.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
