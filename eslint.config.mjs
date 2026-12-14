import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    ignores: ["src/server/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/server/db", "**/server/db.ts"],
              message: "Use withUserStore from src/server/with-store.ts.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**"],
    ignores: ["src/server/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportExpression[source.value=/\\bserver\\Wdb(\\.ts)?$/]",
          message: "Use withUserStore from src/server/with-store.ts.",
        },
        {
          selector:
            "NewExpression:matches([callee.name='PrismaClient'], [callee.property.name='PrismaClient'])",
          message: "Use withUserStore from src/server/with-store.ts.",
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "coverage/**",
    "next-env.d.ts",
    "src/generated/**",
  ]),
]);
