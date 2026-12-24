-- To erase a client that has just been saved with a booking, when the reception
-- undoes it, and the ones that a demo store does not need any more. The clients
-- that already exist count from this migration. It never changes.
ALTER TABLE "app"."client"
ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
GRANT INSERT ("created_at") ON "app"."client" TO "app_runtime";

-- A client with an appointment or a conversation stays: the foreign keys refuse it.
CREATE POLICY "client_undo" ON "app"."client"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND "created_at" > now() - interval '10 seconds');

-- After the reminder, the client already knows about the booking.
ALTER POLICY "appointment_undo" ON "app"."appointment"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND "source" = 'reception'
        AND "status" = 'pending'
        AND "reminder_sent_at" IS NULL
        AND "created_at" > now() - interval '10 seconds');
