-- Mục 6: Defense-in-depth PostgreSQL Row-Level Security (RLS)
-- 1. Create a non-superuser, NOBYPASSRLS runtime role for scoped transactions (`SET LOCAL ROLE securepark_app`).
DO $$ BEGIN
    CREATE ROLE securepark_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

GRANT USAGE ON SCHEMA public TO securepark_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO securepark_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO securepark_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO securepark_app;

-- 2. Enable Row-Level Security on multi-tenant sensitive tables
ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "parking_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "login_sessions" ENABLE ROW LEVEL SECURITY;

-- 3. Policies for `vehicles`
DROP POLICY IF EXISTS vehicles_select_policy ON "vehicles";
CREATE POLICY vehicles_select_policy ON "vehicles"
    FOR SELECT
    TO securepark_app
    USING (
        current_setting('app.current_user_role', true) IN ('ADMIN', 'STAFF')
        OR (
            current_setting('app.current_user_role', true) = 'CUSTOMER'
            AND "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

DROP POLICY IF EXISTS vehicles_insert_policy ON "vehicles";
CREATE POLICY vehicles_insert_policy ON "vehicles"
    FOR INSERT
    TO securepark_app
    WITH CHECK (
        current_setting('app.current_user_role', true) = 'ADMIN'
        OR (
            current_setting('app.current_user_role', true) = 'CUSTOMER'
            AND "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

DROP POLICY IF EXISTS vehicles_update_policy ON "vehicles";
CREATE POLICY vehicles_update_policy ON "vehicles"
    FOR UPDATE
    TO securepark_app
    USING (
        current_setting('app.current_user_role', true) = 'ADMIN'
        OR (
            current_setting('app.current_user_role', true) = 'CUSTOMER'
            AND "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.current_user_role', true) = 'ADMIN'
        OR (
            current_setting('app.current_user_role', true) = 'CUSTOMER'
            AND "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

DROP POLICY IF EXISTS vehicles_delete_policy ON "vehicles";
CREATE POLICY vehicles_delete_policy ON "vehicles"
    FOR DELETE
    TO securepark_app
    USING (
        current_setting('app.current_user_role', true) = 'ADMIN'
        OR (
            current_setting('app.current_user_role', true) = 'CUSTOMER'
            AND "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- 4. Policies for `parking_sessions`
DROP POLICY IF EXISTS parking_sessions_select_policy ON "parking_sessions";
CREATE POLICY parking_sessions_select_policy ON "parking_sessions"
    FOR SELECT
    TO securepark_app
    USING (
        current_setting('app.current_user_role', true) = 'ADMIN'
        OR (
            current_setting('app.current_user_role', true) = 'STAFF'
            AND (
                "status" = 'PARKING'
                OR "staff_in_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                OR "staff_out_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        )
        OR (
            current_setting('app.current_user_role', true) = 'CUSTOMER'
            AND "customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

DROP POLICY IF EXISTS parking_sessions_write_policy ON "parking_sessions";
CREATE POLICY parking_sessions_write_policy ON "parking_sessions"
    FOR ALL
    TO securepark_app
    USING (current_setting('app.current_user_role', true) IN ('ADMIN', 'STAFF'))
    WITH CHECK (current_setting('app.current_user_role', true) IN ('ADMIN', 'STAFF'));

-- 5. Policies for `login_sessions`
DROP POLICY IF EXISTS login_sessions_access_policy ON "login_sessions";
CREATE POLICY login_sessions_access_policy ON "login_sessions"
    FOR ALL
    TO securepark_app
    USING (
        current_setting('app.current_user_role', true) = 'ADMIN'
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.current_user_role', true) = 'ADMIN'
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );
