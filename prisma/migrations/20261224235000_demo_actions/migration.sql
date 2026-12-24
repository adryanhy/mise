-- When the reception gave the conversation back to the agent, to undo it.
ALTER TABLE "app"."conversation" ADD COLUMN "handed_back_at" TIMESTAMPTZ(3);

-- How many messages the AI answered on this day. A column, and not a count of the
-- messages, because the demo reset erases them and must not give more credit.
ALTER TABLE "app"."store"
ADD COLUMN "agent_day" DATE,
ADD COLUMN "agent_answers" INTEGER NOT NULL DEFAULT 0,
ADD CONSTRAINT "store_agent_answers_range" CHECK ("agent_answers" >= 0);

GRANT UPDATE ("handed_back_at") ON "app"."conversation" TO "app_runtime";
GRANT UPDATE ("agent_day", "agent_answers") ON "app"."store" TO "app_runtime";

-- The reception can undo what it has just booked, also outside a demo store. The
-- other DELETE policy of this table, for the demo reset, still needs "is_demo".
CREATE POLICY "appointment_undo" ON "app"."appointment"
    FOR DELETE TO "app_runtime"
    USING ("store_id" = nullif(current_setting('app.store_id', true), '')::uuid
        AND "source" = 'reception'
        AND "status" = 'pending'
        AND "created_at" > now() - interval '10 seconds');
