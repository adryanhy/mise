-- The limits that the server already applies to the catalog, now in the database
-- too. No data changes. Each table is checked before the change: with a row out of
-- the limits, the migration stops and nothing changes.

ALTER TABLE "app"."professional"
    DROP CONSTRAINT "professional_name_length",
    ADD CONSTRAINT "professional_name_length" CHECK (char_length("name") BETWEEN 1 AND 60);

ALTER TABLE "app"."procedure"
    DROP CONSTRAINT "procedure_name_length",
    ADD CONSTRAINT "procedure_name_length" CHECK (char_length("name") BETWEEN 1 AND 60),
    DROP CONSTRAINT "procedure_price_cents_range",
    ADD CONSTRAINT "procedure_price_cents_range" CHECK ("price_cents" BETWEEN 100 AND 9999999);

ALTER TABLE "app"."package"
    DROP CONSTRAINT "package_name_length",
    ADD CONSTRAINT "package_name_length" CHECK (char_length("name") BETWEEN 1 AND 60),
    DROP CONSTRAINT "package_sessions_total_range",
    ADD CONSTRAINT "package_sessions_total_range" CHECK ("sessions_total" BETWEEN 2 AND 50),
    DROP CONSTRAINT "package_price_cents_range",
    ADD CONSTRAINT "package_price_cents_range" CHECK ("price_cents" BETWEEN 100 AND 9999999);
