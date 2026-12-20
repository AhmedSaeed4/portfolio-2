import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the local GitHub API during development. Pages serves it in production.
  output: process.env.NODE_ENV === "development" ? undefined : "export",
};

export default nextConfig;
