import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Sources of restricted modules. They match the end of the path, so that "./"
// and "../" in the middle make no difference.
const DB_FROM_OUTSIDE = String.raw`(^|\/)server\/(.*\/)?db(\.\w+)?$`;
const DB_FROM_SERVER = String.raw`^(@|\.{1,2})\/(.*\/)?db(\.\w+)?$`;
const GENERATED = String.raw`^(@|\.{1,2})\/(.*\/)?generated(\/|$)`;

const useWithStore = "Use withUserStore from src/server/with-store.ts.";
const onlyWithStore = "Only src/server/with-store.ts can import db.ts.";

const restrictImports = (message, ...sources) => [
  "error",
  { patterns: sources.map((regex) => ({ regex, message })) },
];

const dynamicImport = (message, source) => ({
  selector: `ImportExpression[source.value=/${source}/i]`,
  message,
});

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    ignores: ["src/**"],
    rules: {
      "no-restricted-imports": restrictImports(useWithStore, DB_FROM_OUTSIDE),
    },
  },
  {
    files: ["src/**"],
    ignores: ["src/server/**"],
    rules: {
      "no-restricted-imports": restrictImports(
        useWithStore,
        DB_FROM_OUTSIDE,
        GENERATED,
      ),
      "no-restricted-syntax": [
        "error",
        dynamicImport(useWithStore, DB_FROM_OUTSIDE),
        dynamicImport(useWithStore, GENERATED),
        {
          selector: "ImportExpression:not([source.type='Literal'])",
          message: "Use a string literal, so that lint can check the source.",
        },
        {
          selector:
            "NewExpression:matches([callee.name='PrismaClient'], [callee.property.name='PrismaClient'])",
          message: useWithStore,
        },
      ],
    },
  },
  {
    files: ["src/server/**"],
    ignores: ["src/server/with-store.ts"],
    rules: {
      "no-restricted-imports": restrictImports(onlyWithStore, DB_FROM_SERVER),
      "no-restricted-syntax": [
        "error",
        dynamicImport(onlyWithStore, DB_FROM_SERVER),
        {
          selector: `ImportExpression[source.quasis.0.value.cooked=/${DB_FROM_SERVER}/i]`,
          message: onlyWithStore,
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
