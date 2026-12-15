-- The reservation is the only writer of orders. It creates them, never changes
-- or deletes them. Without `id`, `status`, `created_at` and `updated_at`, every
-- new order takes the defaults: a new id, `awaiting_deposit` and the time of now.
GRANT INSERT (
    "store_id",
    "fulfillment_date",
    "fulfillment_time",
    "fulfillment_type",
    "delivery_fee_cents",
    "total_cents",
    "deposit_cents",
    "acceptance_key"
) ON "app"."order" TO "app_runtime";
GRANT INSERT (
    "store_id",
    "order_id",
    "variant_id",
    "quantity",
    "product_name",
    "variant_name",
    "unit_price_cents",
    "agenda_weight"
) ON "app"."order_item" TO "app_runtime";

CREATE POLICY "order_insert" ON "app"."order"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "order_item_insert" ON "app"."order_item"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);
