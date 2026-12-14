import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Otherwise `next dev` writes an AGENTS.md file to the repository root.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
