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

// Only with-store.ts sets the context that row level security reads. The unsafe
// methods accept SQL built from text, so no other file in src/ can use them.
const UNSAFE_SQL = "RawUnsafe";
const CONTEXT_SQL = String.raw`set_config|\bapp"?\s*\.\s*"?(user|store)_id\b`;
const useSqlTag = "Use the Prisma.sql`...` form, with the values in ${}.";
const rawSql = [
  [`Identifier[name=/${UNSAFE_SQL}/]`, "Use $queryRaw or $executeRaw."],
  [`Literal[value=/${UNSAFE_SQL}/]`, "Use $queryRaw or $executeRaw."],
  [
    `TemplateElement[value.raw=/${UNSAFE_SQL}/]`,
    "Use $queryRaw or $executeRaw.",
  ],
  [`Literal[value=/${CONTEXT_SQL}/i]`, useWithStore],
  [`TemplateElement[value.raw=/${CONTEXT_SQL}/i]`, useWithStore],
  // These Prisma helpers also turn text into SQL. The objects are not checked by
  // name, because an import can rename them. Only String.raw is harmless.
  ["MemberExpression[property.name='raw'][object.name!='String']", useSqlTag],
  ["MemberExpression[property.name='Sql']", useSqlTag],
  [
    "MemberExpression[property.name='sql']:not(TaggedTemplateExpression > .tag)",
    useSqlTag,
  ],
  [
    "MemberExpression[computed=true] > Literal[value=/^(raw|sql)$/i]",
    useSqlTag,
  ],
  [
    "MemberExpression[computed=true] TemplateElement[value.raw=/^(raw|sql)$/i]",
    useSqlTag,
  ],
  ["ObjectPattern > Property[key.name=/^(raw|sql)$/i]", useSqlTag],
  // Only Prisma.join has more than one argument, and they are SQL text.
  [
    "CallExpression[callee.property.name='join'][arguments.length>1]",
    useSqlTag,
  ],
].map(([selector, message]) => ({ selector, message }));

// src/server can use the generated types and helpers, but only db.ts can use the
// client class and the packages that open a connection.
const connectionPatterns = [
  { regex: GENERATED_INTERNAL, message: onlyDb },
  { regex: GENERATED, importNames: ["PrismaClient"], message: onlyDb },
  { regex: DB_PACKAGE, message: onlyDb },
];

const serverSyntax = [
  dynamicImport(onlyWithStore, DB_FROM_SERVER),
  dynamicImport(onlyDb, GENERATED),
  dynamicImport(onlyDb, DB_PACKAGE),
  literalSource,
  newPrismaClient(onlyDb),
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
        ...rawSql,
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
      "no-restricted-syntax": ["error", ...serverSyntax, ...rawSql],
    },
  },
  {
    files: ["src/server/db.ts"],
    rules: { "no-restricted-syntax": ["error", ...rawSql] },
  },
  {
    files: ["src/server/with-store.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: connectionPatterns }],
      "no-restricted-syntax": ["error", ...serverSyntax],
    },
  },
  globalIgnores([
    ".next/**",
    "coverage/**",
    "next-env.d.ts",
    "src/generated/**",
  ]),
]);
