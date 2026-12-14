import { createLocalAdminClient, localDatabaseUrl } from "./local-admin.ts";

// The migration creates app_runtime without login. This enables it in a local
// database, with the password that DATABASE_URL already has.
const runtimeUrl = localDatabaseUrl("DATABASE_URL");
const password = decodeURIComponent(runtimeUrl.password);
if (runtimeUrl.username !== "app_runtime" || !password) {
  throw new Error("DATABASE_URL must have the app_runtime user and a password");
}

const admin = createLocalAdminClient();
try {
  await admin.$transaction([
    admin.$queryRaw`SELECT set_config('setup.password', ${password}, true)`,
    admin.$executeRaw`
      DO $$ BEGIN
        EXECUTE format(
          'ALTER ROLE app_runtime LOGIN PASSWORD %L',
          current_setting('setup.password')
        );
      END $$
    `,
  ]);
  console.log("Login enabled for app_runtime");
} finally {
  await admin.$disconnect();
}
