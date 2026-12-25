-- Erases the old talk of the demo stores even when nobody writes in them. The
-- same rules as forgetOldTalk, in src/server/demo/cleanup.ts, which also keeps the
-- conversation that is about to get a message.

-- It runs as the role of the migrations, which passes through the forced RLS. So,
-- it checks "is_demo" itself, and app_runtime cannot call it.
CREATE FUNCTION "app"."forget_old_demo_talk"() RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = "app", pg_temp
AS $$
DECLARE
    demo_id uuid;
    before timestamptz := now() - interval '24 hours';
BEGIN
    FOR demo_id IN
        SELECT s."id" FROM "app"."store" s WHERE s."is_demo" ORDER BY s."id"
    LOOP
        -- The lock of lockStore, in src/server/store/lock.ts. The store may have
        -- stopped being a demo while this waited for it.
        PERFORM 1 FROM "app"."store" s
        WHERE s."id" = demo_id AND s."is_demo"
        FOR UPDATE;
        CONTINUE WHEN NOT FOUND;

        DELETE FROM "app"."message" m
        WHERE m."store_id" = demo_id AND m."created_at" < before;

        DELETE FROM "app"."conversation" v
        WHERE v."store_id" = demo_id AND v."last_message_at" < before
          AND NOT EXISTS (
              SELECT 1 FROM "app"."message" m
              WHERE m."store_id" = demo_id AND m."conversation_id" = v."id"
          );

        DELETE FROM "app"."client" c
        WHERE c."store_id" = demo_id AND c."created_at" < before
          AND NOT EXISTS (
              SELECT 1 FROM "app"."appointment" a
              WHERE a."store_id" = demo_id AND a."client_id" = c."id"
          )
          AND NOT EXISTS (
              SELECT 1 FROM "app"."conversation" v
              WHERE v."store_id" = demo_id AND v."client_id" = c."id"
          );
    END LOOP;
END
$$;

REVOKE ALL ON FUNCTION "app"."forget_old_demo_talk"() FROM PUBLIC;

-- Also the API roles of Supabase, when they exist. They have no access to the
-- schema either.
DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN
        SELECT rolname FROM pg_roles
        WHERE rolname IN ('anon', 'authenticated', 'service_role')
    LOOP
        EXECUTE format(
            'REVOKE ALL ON FUNCTION "app"."forget_old_demo_talk"() FROM %I',
            api_role
        );
    END LOOP;
END
$$;

-- Every hour. The PostgreSQL of the CI and of docker-compose.yml has no pg_cron:
-- there, only the function exists.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_available_extensions WHERE name = 'pg_cron') THEN
        CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA pg_catalog;
        PERFORM cron.schedule(
            'forget-old-demo-talk',
            '0 * * * *',
            'SELECT app.forget_old_demo_talk()'
        );
    END IF;
END
$$;
