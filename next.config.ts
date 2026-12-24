import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Otherwise `next dev` writes an AGENTS.md file to the repository root.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // In development, Next.js logs the arguments of every action, and they can
  // have a password or personal data.
  logging: { serverFunctions: false },
  poweredByHeader: false,
  headers: () => [
    {
      source: "/:path*",
      headers: [
        // No other site can show the app in a frame and trick people into
        // clicking.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=()",
        },
      ],
    },
    // The link of the e-mail has a code that changes the password. Being last,
    // this replaces the policy above.
    ...["/recuperar-senha", "/nova-senha"].map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    })),
  ],
};

export default nextConfig;
