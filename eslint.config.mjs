import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Sources of restricted modules. They match the end of the path, so that "./"
// and "../" in the middle make no difference.
const DB_FROM_OUTSIDE = String.raw`(^|\/)server\/(.*\/)?db(\.\w+)?$`;
const DB_FROM_SERVER = String.raw`^(@|\.{1,2})\/(.*\/)?db(\.\w+)?$`;
const GENERATED = String.raw`^(@|\.{1,2})\/(.*\/)?generated(\/|$)`;
const GENERATED_INTERNAL = String.raw`^(@|\.{1,2})\/(.*\/)?generated(\/(?!prisma\/client(\.ts)?$)|$)`;
const DB_PACKAGE = String.raw`^(@prisma\/(client|adapter-pg)|pg)(\/|$)`;

const useWithStore = "Use withUserStore from src/server/with-store.ts.";
const onlyWithStore = "Only src/server/with-store.ts can import db.ts.";
const onlyDb = "Only src/server/db.ts can connect to the database.";

const restrictImports = (message, ...sources) => [
  "error",
  { patterns: sources.map((regex) => ({ regex, message })) },
];

const dynamicImport = (message, source) => ({
  selector: `ImportExpression[source.value=/${source}/i]`,
  message,
});

const literalSource = {
  selector: "ImportExpression:not([source.type='Literal'])",
  message: "Use a string literal, so that lint can check the source.",
};

const newPrismaClient = (message) => ({
  selector:
    "NewExpression:matches([callee.name='PrismaClient'], [callee.property.name='PrismaClient'])",
  message,
});

// src/server can use the generated types and helpers, but only db.ts can use the
// client class and the packages that open a connection.
const connectionPatterns = [
  { regex: GENERATED_INTERNAL, message: onlyDb },
  { regex: GENERATED, importNames: ["PrismaClient"], message: onlyDb },
  { regex: DB_PACKAGE, message: onlyDb },
];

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
        DB_PACKAGE,
      ),
      "no-restricted-syntax": [
        "error",
        dynamicImport(useWithStore, DB_FROM_OUTSIDE),
        dynamicImport(useWithStore, GENERATED),
        dynamicImport(useWithStore, DB_PACKAGE),
        literalSource,
        newPrismaClient(useWithStore),
      ],
    },
  },
  {
    files: ["src/**"],
    rules: { "import/no-extraneous-dependencies": "error" },
  },
  {
    files: ["src/server/**"],
    ignores: ["src/server/db.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: DB_FROM_SERVER, message: onlyWithStore },
            ...connectionPatterns,
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        dynamicImport(onlyWithStore, DB_FROM_SERVER),
        dynamicImport(onlyDb, GENERATED),
        dynamicImport(onlyDb, DB_PACKAGE),
        literalSource,
        newPrismaClient(onlyDb),
      ],
    },
  },
  {
    files: ["src/server/with-store.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: connectionPatterns }],
    },
  },
  globalIgnores([
    ".next/**",
    "coverage/**",
    "next-env.d.ts",
    "src/generated/**",
  ]),
]);
