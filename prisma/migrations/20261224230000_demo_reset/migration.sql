-- What the demo reset needs: creating the catalog, writing the address, and
-- deleting. Only adds, so the previous version of the code keeps working.

-- Only an administrator marks a store as a demo: app_runtime can read this
-- column, but has no privilege to write it.
ALTER TABLE "app"."store" ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false;

GRANT UPDATE (
    "address_line",
    "address_district",
    "address_reference",
    "phone"
) ON "app"."store" TO "app_runtime";
GRANT INSERT ("store_id", "name", "role_label", "active")
    ON "app"."professional" TO "app_runtime";
GRANT INSERT ("store_id", "name", "duration_min", "price_cents", "active")
    ON "app"."procedure" TO "app_runtime";
GRANT INSERT ("store_id", "procedure_id", "professional_id")
    ON "app"."procedure_professional" TO "app_runtime";
GRANT INSERT ("store_id", "procedure_id", "name", "sessions_total", "price_cents")
    ON "app"."package" TO "app_runtime";
GRANT DELETE ON
    "app"."message",
    "app"."conversation",
    "app"."appointment",
    "app"."client",
    "app"."package",
    "app"."procedure_professional",
    "app"."procedure",
    "app"."professional"
TO "app_runtime";

-- The policies ask for the store of the user and for a demo store. So, the
-- database keeps the data of a real store even if the code is wrong.
CREATE POLICY "professional_insert" ON "app"."professional"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "professional"."store_id" AND s."is_demo"
        ));

CREATE POLICY "procedure_insert" ON "app"."procedure"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "procedure"."store_id" AND s."is_demo"
        ));

CREATE POLICY "procedure_professional_insert" ON "app"."procedure_professional"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "procedure_professional"."store_id" AND s."is_demo"
        ));

CREATE POLICY "package_insert" ON "app"."package"
    FOR INSERT TO "app_runtime"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "package"."store_id" AND s."is_demo"
        ));

CREATE POLICY "message_delete" ON "app"."message"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "message"."store_id" AND s."is_demo"
        ));

CREATE POLICY "conversation_delete" ON "app"."conversation"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "conversation"."store_id" AND s."is_demo"
        ));

CREATE POLICY "appointment_delete" ON "app"."appointment"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "appointment"."store_id" AND s."is_demo"
        ));

CREATE POLICY "client_delete" ON "app"."client"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "client"."store_id" AND s."is_demo"
        ));

CREATE POLICY "package_delete" ON "app"."package"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "package"."store_id" AND s."is_demo"
        ));

CREATE POLICY "procedure_professional_delete" ON "app"."procedure_professional"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "procedure_professional"."store_id" AND s."is_demo"
        ));

CREATE POLICY "procedure_delete" ON "app"."procedure"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "procedure"."store_id" AND s."is_demo"
        ));

CREATE POLICY "professional_delete" ON "app"."professional"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM "app"."store" s
            WHERE s."id" = "professional"."store_id" AND s."is_demo"
        ));
