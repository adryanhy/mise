-- CreateTable
CREATE TABLE "app"."product" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "lead_days" INTEGER NOT NULL,
    "allows_delivery" BOOLEAN NOT NULL,
    "agenda_weight" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "product_description_length" CHECK (char_length("description") <= 500),
    CONSTRAINT "product_lead_days_range" CHECK ("lead_days" BETWEEN 0 AND 365),
    CONSTRAINT "product_agenda_weight_range" CHECK ("agenda_weight" BETWEEN 1 AND 1000)
);

-- CreateTable
CREATE TABLE "app"."product_variant" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name" TEXT,
    "price_cents" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "product_variant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_variant_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "product_variant_price_cents_range" CHECK ("price_cents" BETWEEN 1 AND 10000000)
);

-- CreateIndex
CREATE UNIQUE INDEX "product_store_id_id_key" ON "app"."product"("store_id", "id");

-- CreateIndex
CREATE INDEX "product_variant_store_id_product_id_idx" ON "app"."product_variant"("store_id", "product_id");

-- Inactive products keep their name, because they can become active again.
CREATE UNIQUE INDEX "product_store_id_lower_name_key"
    ON "app"."product"("store_id", lower("name"));

-- A removed variant frees its name. NULLS NOT DISTINCT also limits a product to
-- one active variant without a name.
CREATE UNIQUE INDEX "product_variant_product_id_lower_name_active_key"
    ON "app"."product_variant"("product_id", lower("name")) NULLS NOT DISTINCT
    WHERE "active";

-- AddForeignKey
ALTER TABLE "app"."product" ADD CONSTRAINT "product_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "app"."store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
-- With the store in the key, a variant cannot point to a product of another store.
ALTER TABLE "app"."product_variant" ADD CONSTRAINT "product_variant_store_id_product_id_fkey" FOREIGN KEY ("store_id", "product_id") REFERENCES "app"."product"("store_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The application never deletes a product or a variant, and never changes the
-- store or the product that a row belongs to.
GRANT SELECT ON "app"."product", "app"."product_variant" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "name",
    "description",
    "lead_days",
    "allows_delivery",
    "agenda_weight",
    "active",
    "created_at",
    "updated_at"
), UPDATE (
    "name",
    "description",
    "lead_days",
    "allows_delivery",
    "agenda_weight",
    "active",
    "updated_at"
) ON "app"."product" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "product_id",
    "name",
    "price_cents",
    "active"
), UPDATE (
    "name",
    "price_cents",
    "active"
) ON "app"."product_variant" TO "app_runtime";

ALTER TABLE "app"."product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."product" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app"."product_variant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."product_variant" FORCE ROW LEVEL SECURITY;

CREATE POLICY "product_select" ON "app"."product"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "product_insert" ON "app"."product"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "product_update" ON "app"."product"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "product_variant_select" ON "app"."product_variant"
    FOR SELECT TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "product_variant_insert" ON "app"."product_variant"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "product_variant_update" ON "app"."product_variant"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);
