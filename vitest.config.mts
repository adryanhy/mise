import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

if (existsSync(".env")) process.loadEnvFile(".env");

const fromRoot = (path: string) =>
  fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": fromRoot("./src"),
      // Next.js resolves this marker itself. Outside Next.js it must be empty.
      "server-only": fromRoot(
        "./node_modules/next/dist/compiled/server-only/empty.js",
      ),
    },
  },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["{src,scripts}/**/*.test.ts"] },
      },
      {
        extends: true,
        test: {
          name: "integration",
          // The files share one database server, and some tests change a role.
          fileParallelism: false,
          include: ["tests/integration/**/*.test.ts"],
        },
      },
    ],
  },
});
