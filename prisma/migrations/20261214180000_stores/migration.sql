-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "app";

-- CreateEnum
CREATE TYPE "app"."pix_key_type" AS ENUM ('cpf', 'cnpj', 'email', 'phone', 'random');

-- CreateTable
CREATE TABLE "app"."store" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "pix_key_type" "app"."pix_key_type",
    "pix_key" TEXT,
    "deposit_bps" INTEGER NOT NULL DEFAULT 5000,
    "delivery_fee_cents" INTEGER,
    "cancellation_policy" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "store_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "store_pix_key_pair" CHECK (("pix_key" IS NULL) = ("pix_key_type" IS NULL)),
    -- 77 is the longest key that the Pix directory (DICT) of the Central Bank accepts.
    CONSTRAINT "store_pix_key_length" CHECK (char_length("pix_key") BETWEEN 1 AND 77),
    CONSTRAINT "store_deposit_bps_range" CHECK ("deposit_bps" BETWEEN 0 AND 10000),
    CONSTRAINT "store_delivery_fee_cents_range" CHECK ("delivery_fee_cents" BETWEEN 0 AND 100000),
    CONSTRAINT "store_cancellation_policy_length" CHECK (char_length("cancellation_policy") <= 1000)
);

-- CreateTable
CREATE TABLE "app"."store_member" (
    "user_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,

    CONSTRAINT "store_member_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE INDEX "store_member_store_id_idx" ON "app"."store_member"("store_id");

-- AddForeignKey
ALTER TABLE "app"."store_member" ADD CONSTRAINT "store_member_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Application role. It has no login and no password here: both are set outside Git.
-- Roles belong to the whole server, so it can already exist. In that case, refuse
-- a role that is more powerful than expected instead of silently trusting it.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        CREATE ROLE "app_runtime" NOLOGIN;
    ELSIF EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'app_runtime'
          AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
    ) THEN
        RAISE EXCEPTION 'Role app_runtime already exists with elevated attributes';
    END IF;
END
$$;

-- Nobody gets access by default, including the Supabase API roles when they exist.
REVOKE ALL ON SCHEMA "app" FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA "app" FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN
        SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
    LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA "app" FROM %I', api_role);
        EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA "app" FROM %I', api_role);
    END LOOP;
END
$$;

-- The application reads its membership and store, and edits only the store settings.
GRANT USAGE ON SCHEMA "app" TO "app_runtime";
GRANT SELECT ON "app"."store_member" TO "app_runtime";
GRANT SELECT ON "app"."store" TO "app_runtime";
GRANT UPDATE (
    "name",
    "pix_key_type",
    "pix_key",
    "deposit_bps",
    "delivery_fee_cents",
    "cancellation_policy",
    "updated_at"
) ON "app"."store" TO "app_runtime";

-- Row level security. FORCE also applies it to the table owner, so administrative
-- operations need a role with BYPASSRLS.
ALTER TABLE "app"."store" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."store" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."store_member" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."store_member" FORCE ROW LEVEL SECURITY;

-- A missing or empty setting becomes NULL and matches no row. A malformed one fails.
CREATE POLICY "store_member_select" ON "app"."store_member"
    FOR SELECT TO "app_runtime"
    USING ("user_id" = nullif(current_setting('app.user_id', true), '')::uuid);

CREATE POLICY "store_select" ON "app"."store"
    FOR SELECT TO "app_runtime"
    USING ("id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "store_update" ON "app"."store"
    FOR UPDATE TO "app_runtime"
    USING ("id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("id" = nullif(current_setting('app.store_id', true), '')::uuid);
