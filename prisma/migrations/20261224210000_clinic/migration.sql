-- The clinic, its schedule and its conversations. Only adds, so the previous
-- version of the code keeps working.

-- Lets the exclusion constraint of the appointments compare a uuid. Supabase
-- keeps its extensions in this schema. The application role needs no access to it.
CREATE SCHEMA IF NOT EXISTS "extensions";
CREATE EXTENSION IF NOT EXISTS "btree_gist" WITH SCHEMA "extensions";

-- CreateEnum
CREATE TYPE "app"."appointment_status" AS ENUM ('pending', 'confirmed', 'cancelled', 'missed');

-- CreateEnum
CREATE TYPE "app"."appointment_source" AS ENUM ('agent', 'reception', 'seed');

-- CreateEnum
CREATE TYPE "app"."conversation_state" AS ENUM ('agent', 'needs_reception', 'with_reception');

-- CreateEnum
CREATE TYPE "app"."handoff_reason" AS ENUM ('health', 'reschedule', 'cancel', 'unknown', 'human');

-- CreateEnum
CREATE TYPE "app"."message_author" AS ENUM ('client', 'agent', 'reception', 'system');

-- AlterTable
ALTER TABLE "app"."store" ADD COLUMN "address_district" TEXT,
ADD COLUMN "address_line" TEXT,
ADD COLUMN "address_reference" TEXT,
ADD COLUMN "phone" TEXT,
ADD COLUMN "segment" TEXT NOT NULL DEFAULT 'estetica',
ADD COLUMN "slot_step_min" INTEGER NOT NULL DEFAULT 30,
ADD CONSTRAINT "store_segment_length" CHECK (char_length("segment") BETWEEN 1 AND 40),
ADD CONSTRAINT "store_address_line_length" CHECK (char_length("address_line") BETWEEN 1 AND 200),
ADD CONSTRAINT "store_address_district_length" CHECK (char_length("address_district") BETWEEN 1 AND 80),
ADD CONSTRAINT "store_address_reference_length" CHECK (char_length("address_reference") BETWEEN 1 AND 200),
ADD CONSTRAINT "store_phone_length" CHECK (char_length("phone") BETWEEN 1 AND 20),
ADD CONSTRAINT "store_slot_step_min_range" CHECK ("slot_step_min" BETWEEN 5 AND 240);

-- CreateTable
CREATE TABLE "app"."professional" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role_label" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "professional_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "professional_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "professional_role_label_length" CHECK (char_length("role_label") BETWEEN 1 AND 80)
);

-- CreateTable
CREATE TABLE "app"."procedure" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "procedure_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "procedure_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "procedure_duration_min_range" CHECK ("duration_min" BETWEEN 10 AND 480 AND "duration_min" % 10 = 0),
    CONSTRAINT "procedure_price_cents_range" CHECK ("price_cents" >= 0)
);

-- CreateTable
CREATE TABLE "app"."procedure_professional" (
    "store_id" UUID NOT NULL,
    "procedure_id" UUID NOT NULL,
    "professional_id" UUID NOT NULL,

    CONSTRAINT "procedure_professional_pkey" PRIMARY KEY ("store_id","procedure_id","professional_id")
);

-- CreateTable
CREATE TABLE "app"."package" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "procedure_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sessions_total" INTEGER NOT NULL,
    "price_cents" INTEGER NOT NULL,

    CONSTRAINT "package_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "package_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "package_sessions_total_range" CHECK ("sessions_total" >= 1),
    CONSTRAINT "package_price_cents_range" CHECK ("price_cents" >= 0)
);

-- CreateTable
CREATE TABLE "app"."client" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,

    CONSTRAINT "client_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "client_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "client_phone_length" CHECK (char_length("phone") BETWEEN 1 AND 20)
);

-- CreateTable
CREATE TABLE "app"."appointment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "procedure_id" UUID NOT NULL,
    "professional_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "app"."appointment_status" NOT NULL DEFAULT 'pending',
    "source" "app"."appointment_source" NOT NULL,
    "package_label" TEXT,
    "reminder_sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "appointment_package_label_length" CHECK (char_length("package_label") BETWEEN 1 AND 20),
    CONSTRAINT "appointment_ends_after_start" CHECK ("starts_at" < "ends_at"),
    -- The same zone as BUSINESS_TIME_ZONE in src/lib/business-date.ts. Ending at
    -- midnight sharp is still the same day.
    CONSTRAINT "appointment_same_day" CHECK (
        ("starts_at" AT TIME ZONE 'America/Sao_Paulo')::date
        = (("ends_at" AT TIME ZONE 'America/Sao_Paulo') - interval '1 millisecond')::date
    ),
    -- The end is not included, so one can start when the other ends. This check runs
    -- before the foreign keys, so the store keeps it from answering about another one.
    CONSTRAINT "appointment_no_overlap" EXCLUDE USING gist (
        "store_id" WITH =,
        "professional_id" WITH =,
        tstzrange("starts_at", "ends_at") WITH &&
    ) WHERE ("status" IN ('pending', 'confirmed'))
);

-- CreateTable
CREATE TABLE "app"."conversation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "state" "app"."conversation_state" NOT NULL DEFAULT 'agent',
    "handoff_reason" "app"."handoff_reason",
    "last_message_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "agent_busy_since" TIMESTAMPTZ(3),

    CONSTRAINT "conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."message" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "author" "app"."message_author" NOT NULL,
    "author_name" TEXT,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "message_author_name_length" CHECK (char_length("author_name") BETWEEN 1 AND 80),
    CONSTRAINT "message_body_length" CHECK (char_length("body") BETWEEN 1 AND 2000)
);

-- CreateIndex
CREATE UNIQUE INDEX "professional_store_id_id_key" ON "app"."professional"("store_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "procedure_store_id_id_key" ON "app"."procedure"("store_id", "id");

-- CreateIndex
CREATE INDEX "procedure_professional_store_id_professional_id_idx" ON "app"."procedure_professional"("store_id", "professional_id");

-- CreateIndex
CREATE INDEX "package_store_id_procedure_id_idx" ON "app"."package"("store_id", "procedure_id");

-- CreateIndex
CREATE UNIQUE INDEX "client_store_id_id_key" ON "app"."client"("store_id", "id");

-- CreateIndex
CREATE INDEX "appointment_store_id_starts_at_idx" ON "app"."appointment"("store_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_store_id_client_id_idx" ON "app"."appointment"("store_id", "client_id");

-- CreateIndex
CREATE INDEX "appointment_store_id_procedure_id_professional_id_idx" ON "app"."appointment"("store_id", "procedure_id", "professional_id");

-- CreateIndex
CREATE INDEX "conversation_store_id_last_message_at_idx" ON "app"."conversation"("store_id", "last_message_at");

-- CreateIndex
CREATE INDEX "conversation_store_id_client_id_idx" ON "app"."conversation"("store_id", "client_id");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_store_id_id_key" ON "app"."conversation"("store_id", "id");

-- CreateIndex
CREATE INDEX "message_store_id_conversation_id_created_at_idx" ON "app"."message"("store_id", "conversation_id", "created_at");

-- AddForeignKey
ALTER TABLE "app"."professional" ADD CONSTRAINT "professional_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."procedure" ADD CONSTRAINT "procedure_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
-- With the store in the key, no row can point to a row of another store.
ALTER TABLE "app"."procedure_professional" ADD CONSTRAINT "procedure_professional_store_id_procedure_id_fkey" FOREIGN KEY ("store_id", "procedure_id") REFERENCES "app"."procedure"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."procedure_professional" ADD CONSTRAINT "procedure_professional_store_id_professional_id_fkey" FOREIGN KEY ("store_id", "professional_id") REFERENCES "app"."professional"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."package" ADD CONSTRAINT "package_store_id_procedure_id_fkey" FOREIGN KEY ("store_id", "procedure_id") REFERENCES "app"."procedure"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."client" ADD CONSTRAINT "client_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."appointment" ADD CONSTRAINT "appointment_store_id_client_id_fkey" FOREIGN KEY ("store_id", "client_id") REFERENCES "app"."client"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
-- Only a professional who does the procedure can be booked for it. A procedure
-- without a professional cannot be booked at all.
ALTER TABLE "app"."appointment" ADD CONSTRAINT "appointment_store_id_procedure_id_professional_id_fkey" FOREIGN KEY ("store_id", "procedure_id", "professional_id") REFERENCES "app"."procedure_professional"("store_id", "procedure_id", "professional_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."conversation" ADD CONSTRAINT "conversation_store_id_client_id_fkey" FOREIGN KEY ("store_id", "client_id") REFERENCES "app"."client"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."message" ADD CONSTRAINT "message_store_id_conversation_id_fkey" FOREIGN KEY ("store_id", "conversation_id") REFERENCES "app"."conversation"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The application reads everything of its store. It writes only what the schedule
-- and the conversations need, and the price of a procedure. Creating the catalog,
-- and deleting anything, comes with the demo reset, in its own migration.
GRANT SELECT ON
    "app"."professional",
    "app"."procedure",
    "app"."procedure_professional",
    "app"."package",
    "app"."client",
    "app"."appointment",
    "app"."conversation",
    "app"."message"
TO "app_runtime";
GRANT UPDATE ("price_cents") ON "app"."procedure" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "name",
    "phone"
) ON "app"."client" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "client_id",
    "procedure_id",
    "professional_id",
    "starts_at",
    "ends_at",
    "status",
    "source",
    "package_label",
    "reminder_sent_at",
    "created_at",
    "updated_at"
), UPDATE (
    "status",
    "reminder_sent_at",
    "updated_at"
) ON "app"."appointment" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "client_id",
    "state",
    "handoff_reason",
    "last_message_at",
    "agent_busy_since"
), UPDATE (
    "state",
    "handoff_reason",
    "last_message_at",
    "agent_busy_since"
) ON "app"."conversation" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "conversation_id",
    "author",
    "author_name",
    "body",
    "created_at"
) ON "app"."message" TO "app_runtime";

ALTER TABLE "app"."professional" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."professional" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."procedure" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."procedure" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."procedure_professional" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."procedure_professional" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."package" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."package" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."client" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."client" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."appointment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."appointment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."conversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."conversation" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."message" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."message" FORCE ROW LEVEL SECURITY;

CREATE POLICY "professional_select" ON "app"."professional"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "procedure_select" ON "app"."procedure"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "procedure_update" ON "app"."procedure"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "procedure_professional_select" ON "app"."procedure_professional"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "package_select" ON "app"."package"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "client_select" ON "app"."client"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "client_insert" ON "app"."client"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "appointment_select" ON "app"."appointment"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "appointment_insert" ON "app"."appointment"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "appointment_update" ON "app"."appointment"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "conversation_select" ON "app"."conversation"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "conversation_insert" ON "app"."conversation"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "conversation_update" ON "app"."conversation"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "message_select" ON "app"."message"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "message_insert" ON "app"."message"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);
