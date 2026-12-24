import { defineConfig } from "vitest/config";
import base from "../vitest.config.mts";

/** Calls the real AI and costs money, so neither CI nor `npm test` runs it. */
export default defineConfig({
  resolve: base.resolve,
  test: {
    environment: "node",
    include: ["scripts/agent-eval.ts"],
    testTimeout: 90_000,
  },
});
