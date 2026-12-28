-- Every store edits its own catalog, not only a demo. Only adds a column and
-- permissions and accepts more values, so no data changes and the previous
-- version of the code keeps working.

-- Without it, the professional stops doing the procedure, but the appointments
-- that need the pair stay.
ALTER TABLE "app"."procedure_professional" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;

-- Before: from 10 minutes, in steps of 10. Now 45 minutes is possible.
ALTER TABLE "app"."procedure"
    DROP CONSTRAINT "procedure_duration_min_range",
    ADD CONSTRAINT "procedure_duration_min_range" CHECK ("duration_min" BETWEEN 5 AND 480 AND "duration_min" % 5 = 0);

-- The role is optional: empty, never null.
ALTER TABLE "app"."professional"
    DROP CONSTRAINT "professional_role_label_length",
    ADD CONSTRAINT "professional_role_label_length" CHECK (char_length("role_label") <= 80);

-- Column by column: no row can change its id or its store.
GRANT UPDATE ("name", "role_label", "active")
    ON "app"."professional" TO "app_runtime";
GRANT UPDATE ("name", "duration_min", "active")
    ON "app"."procedure" TO "app_runtime";
GRANT INSERT ("active"), UPDATE ("active")
    ON "app"."procedure_professional" TO "app_runtime";
GRANT UPDATE ("procedure_id", "name", "sessions_total", "price_cents")
    ON "app"."package" TO "app_runtime";

-- These asked for a demo store. Now they ask only for the store of the user. The
-- clients, appointments, conversations and messages keep the old rule. The foreign
-- keys still refuse to delete what has an appointment.
ALTER POLICY "professional_insert" ON "app"."professional"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

ALTER POLICY "procedure_insert" ON "app"."procedure"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

ALTER POLICY "procedure_professional_insert" ON "app"."procedure_professional"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

ALTER POLICY "package_insert" ON "app"."package"
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

ALTER POLICY "package_delete" ON "app"."package"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

ALTER POLICY "procedure_professional_delete" ON "app"."procedure_professional"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

ALTER POLICY "procedure_delete" ON "app"."procedure"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

ALTER POLICY "professional_delete" ON "app"."professional"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

-- The one of the procedure already exists, for the price.
CREATE POLICY "professional_update" ON "app"."professional"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "procedure_professional_update" ON "app"."procedure_professional"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);

CREATE POLICY "package_update" ON "app"."package"
    FOR UPDATE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid)
    WITH CHECK ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid);
