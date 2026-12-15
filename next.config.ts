import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Otherwise `next dev` writes an AGENTS.md file to the repository root.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // In development, Next.js logs the arguments of every action, and they can
  // have a password or a Pix key.
  logging: { serverFunctions: false },
  // No other site can show the app in a frame and trick people into clicking.
  headers: () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    },
    // The link of the e-mail has a code that changes the password.
    ...["/recuperar-senha", "/nova-senha"].map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    })),
  ],
};

export default nextConfig;
