-- app_runtime writes created_at, so a time in the future would keep a booking
-- or a client open to the undo until then. Only real past times count now.
ALTER POLICY "client_undo" ON "app"."client"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND "created_at" > now() - interval '10 seconds'
        AND "created_at" <= now());

ALTER POLICY "appointment_undo" ON "app"."appointment"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND "source" = 'reception' AND "status" = 'pending'
        AND "reminder_sent_at" IS NULL
        AND "created_at" > now() - interval '10 seconds'
        AND "created_at" <= now());
