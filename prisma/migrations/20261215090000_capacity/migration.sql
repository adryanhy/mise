-- CreateEnum
CREATE TYPE "app"."capacity_mode" AS ENUM ('orders', 'units');

-- CreateEnum
CREATE TYPE "app"."order_status" AS ENUM ('awaiting_deposit', 'confirmed', 'in_production', 'ready', 'delivered', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."fulfillment_type" AS ENUM ('pickup', 'delivery');

-- AlterTable
-- The schedule has its own version, so that saving it does not refuse the other
-- settings of the store open in another tab, and the other way around.
ALTER TABLE "app"."store" ADD COLUMN "capacity_mode" "app"."capacity_mode" NOT NULL DEFAULT 'orders',
ADD COLUMN "schedule_updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "app"."store_weekday" (
    "store_id" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "capacity" INTEGER,
    "opens_at" TIME(0),
    "closes_at" TIME(0),

    CONSTRAINT "store_weekday_pkey" PRIMARY KEY ("store_id","weekday"),
    -- 0 is Sunday.
    CONSTRAINT "store_weekday_weekday_range" CHECK ("weekday" BETWEEN 0 AND 6),
    CONSTRAINT "store_weekday_capacity_range" CHECK ("capacity" >= 0),
    CONSTRAINT "store_weekday_hours" CHECK (
        ("opens_at" IS NULL AND "closes_at" IS NULL)
        OR ("opens_at" IS NOT NULL AND "closes_at" IS NOT NULL AND "opens_at" < "closes_at")
    )
);

-- CreateTable
-- Replaces only the limit of the day, never the hours.
CREATE TABLE "app"."capacity_exception" (
    "store_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "capacity" INTEGER NOT NULL,

    CONSTRAINT "capacity_exception_pkey" PRIMARY KEY ("store_id","date"),
    CONSTRAINT "capacity_exception_capacity_range" CHECK ("capacity" >= 0)
);

-- CreateTable
CREATE TABLE "app"."order" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "status" "app"."order_status" NOT NULL DEFAULT 'awaiting_deposit',
    "fulfillment_date" DATE NOT NULL,
    "fulfillment_time" TIME(0) NOT NULL,
    "fulfillment_type" "app"."fulfillment_type" NOT NULL,
    "delivery_fee_cents" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "deposit_cents" INTEGER NOT NULL,
    "acceptance_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_delivery_fee_cents_range" CHECK ("delivery_fee_cents" BETWEEN 0 AND 100000),
    CONSTRAINT "order_pickup_without_fee" CHECK ("fulfillment_type" = 'delivery' OR "delivery_fee_cents" = 0),
    CONSTRAINT "order_total_cents_range" CHECK ("total_cents" >= 0),
    CONSTRAINT "order_deposit_cents_range" CHECK ("deposit_cents" BETWEEN 0 AND "total_cents"),
    CONSTRAINT "order_acceptance_key_length" CHECK (char_length("acceptance_key") BETWEEN 1 AND 200)
);

-- CreateTable
-- The copies keep the order as it was accepted, even after the product changes.
CREATE TABLE "app"."order_item" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "product_name" TEXT NOT NULL,
    "variant_name" TEXT,
    "unit_price_cents" INTEGER NOT NULL,
    "agenda_weight" INTEGER NOT NULL,

    CONSTRAINT "order_item_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_item_quantity_range" CHECK ("quantity" >= 1),
    CONSTRAINT "order_item_product_name_length" CHECK (char_length("product_name") BETWEEN 1 AND 80),
    CONSTRAINT "order_item_variant_name_length" CHECK (char_length("variant_name") BETWEEN 1 AND 80),
    CONSTRAINT "order_item_unit_price_cents_range" CHECK ("unit_price_cents" BETWEEN 1 AND 10000000),
    CONSTRAINT "order_item_agenda_weight_range" CHECK ("agenda_weight" BETWEEN 1 AND 1000)
);

-- CreateIndex
CREATE UNIQUE INDEX "product_variant_store_id_id_key" ON "app"."product_variant"("store_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "order_store_id_id_key" ON "app"."order"("store_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "order_store_id_acceptance_key_key" ON "app"."order"("store_id", "acceptance_key");

-- CreateIndex
CREATE INDEX "order_store_id_fulfillment_date_idx" ON "app"."order"("store_id", "fulfillment_date");

-- CreateIndex
CREATE INDEX "order_item_store_id_order_id_idx" ON "app"."order_item"("store_id", "order_id");

-- CreateIndex
CREATE INDEX "order_item_store_id_variant_id_idx" ON "app"."order_item"("store_id", "variant_id");

-- AddForeignKey
ALTER TABLE "app"."store_weekday" ADD CONSTRAINT "store_weekday_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."capacity_exception" ADD CONSTRAINT "capacity_exception_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."order" ADD CONSTRAINT "order_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
-- With the store in the key, an item cannot point to an order of another store.
ALTER TABLE "app"."order_item" ADD CONSTRAINT "order_item_store_id_order_id_fkey" FOREIGN KEY ("store_id", "order_id") REFERENCES "app"."order"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
-- Nor to a variant of another store. A variant with orders is never deleted, even
-- when inactive.
ALTER TABLE "app"."order_item" ADD CONSTRAINT "order_item_store_id_variant_id_fkey" FOREIGN KEY ("store_id", "variant_id") REFERENCES "app"."product_variant"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The application edits the schedule. It only reads orders here: creating them
-- comes with the reservation, in its own migration.
GRANT UPDATE ("capacity_mode", "schedule_updated_at") ON "app"."store" TO "app_runtime";
GRANT SELECT ON "app"."store_weekday", "app"."capacity_exception", "app"."order", "app"."order_item" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "weekday",
    "capacity",
    "opens_at",
    "closes_at"
), UPDATE (
    "capacity",
    "opens_at",
    "closes_at"
) ON "app"."store_weekday" TO "app_runtime";
GRANT INSERT ("store_id", "date", "capacity"), UPDATE ("capacity"), DELETE
    ON "app"."capacity_exception" TO "app_runtime";

ALTER TABLE "app"."store_weekday" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."store_weekday" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."capacity_exception" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."capacity_exception" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."order" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."order_item" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."order_item" FORCE ROW LEVEL SECURITY;

CREATE POLICY "store_weekday_select" ON "app"."store_weekday"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "store_weekday_insert" ON "app"."store_weekday"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "store_weekday_update" ON "app"."store_weekday"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "capacity_exception_select" ON "app"."capacity_exception"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "capacity_exception_insert" ON "app"."capacity_exception"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "capacity_exception_update" ON "app"."capacity_exception"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "capacity_exception_delete" ON "app"."capacity_exception"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "order_select" ON "app"."order"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "order_item_select" ON "app"."order_item"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);
