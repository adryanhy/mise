-- Removes the food domain. The deleted data does not come back.

-- Row level security is forced also on the owner. With it off, a role without
-- BYPASSRLS fails here, instead of skipping the rows and opening closed days.
SET LOCAL row_security = off;

-- A day with limit 0, or without a limit, is closed. From now on only the hours
-- say it, so they are cleared before the limit goes away.
UPDATE "app"."store_weekday"
SET "opens_at" = NULL, "closes_at" = NULL
WHERE "capacity" IS NULL OR "capacity" = 0;

-- DropTable
DROP TABLE "app"."order_item";

-- DropTable
DROP TABLE "app"."order";

-- DropTable
DROP TABLE "app"."product_variant";

-- DropTable
DROP TABLE "app"."product";

-- DropTable
DROP TABLE "app"."capacity_exception";

-- AlterTable
-- The checks and the privileges of the columns go away with them.
ALTER TABLE "app"."store_weekday" DROP COLUMN "capacity";

-- AlterTable
ALTER TABLE "app"."store" DROP COLUMN "cancellation_policy",
DROP COLUMN "capacity_mode",
DROP COLUMN "delivery_fee_cents",
DROP COLUMN "deposit_bps",
DROP COLUMN "pix_key",
DROP COLUMN "pix_key_type";

-- DropEnum
DROP TYPE "app"."capacity_mode";

-- DropEnum
DROP TYPE "app"."fulfillment_type";

-- DropEnum
DROP TYPE "app"."order_status";

-- DropEnum
DROP TYPE "app"."pix_key_type";
