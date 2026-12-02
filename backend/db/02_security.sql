-- =============================================================================
-- INDUSTRIAL JARVIS - PostgreSQL Security Hardening & Least-Privilege Roles
-- File: 02_security.sql
-- Target Engine: PostgreSQL 15+ / Supabase PostgreSQL
-- =============================================================================

-- 1. Lock down default PUBLIC schema permissions
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

-- 2. Create least-privilege application and read-only analytics roles (no SUPERUSER)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jarvis_app_role') THEN
        CREATE ROLE jarvis_app_role NOLOGIN NOINHERIT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jarvis_readonly_role') THEN
        CREATE ROLE jarvis_readonly_role NOLOGIN NOINHERIT;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO jarvis_app_role, jarvis_readonly_role;

-- 3. Grant operational CRUD only on mutable domain tables
GRANT SELECT, INSERT, UPDATE ON
    users,
    factories,
    machines,
    alerts,
    maintenance_work_orders
TO jarvis_app_role;

-- 4. Time-series telemetry & model outputs: append + read (prevent silent history rewriting)
GRANT SELECT, INSERT ON
    sensor_readings,
    machine_health_scores,
    ai_predictions,
    assistant_conversations
TO jarvis_app_role;

-- 5. Immutable compliance & approval history: strictly APPEND-ONLY (no UPDATE or DELETE)
GRANT SELECT, INSERT ON
    work_order_history,
    audit_logs
TO jarvis_app_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO jarvis_app_role;

-- 6. Read-only BI / reporting role (excludes users.hashed_password via column-level privilege)
GRANT SELECT (id, email, full_name, role, is_active, created_at) ON users TO jarvis_readonly_role;
GRANT SELECT ON
    factories,
    machines,
    sensor_readings,
    machine_health_scores,
    ai_predictions,
    alerts,
    maintenance_work_orders,
    work_order_history
TO jarvis_readonly_role;

-- 7. Row-Level Security (RLS) policy templates for Supabase / multi-user PostgreSQL
--    FastAPI middleware sets `SET LOCAL app.current_user_id = '<id>'` and
--    `SET LOCAL app.current_user_role = '<role>'` per request when enforcing DB-level RLS.
ALTER TABLE assistant_conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_assistant_conv_isolation ON assistant_conversations;
CREATE POLICY p_assistant_conv_isolation ON assistant_conversations
    FOR ALL
    USING (
        current_setting('app.current_user_role', TRUE) IN ('admin', 'supervisor')
        OR user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::INTEGER
        OR current_setting('app.current_user_id', TRUE) IS NULL
    );

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_audit_logs_read_admin ON audit_logs;
CREATE POLICY p_audit_logs_read_admin ON audit_logs
    FOR SELECT
    USING (
        current_setting('app.current_user_role', TRUE) IN ('admin', 'supervisor')
        OR current_setting('app.current_user_role', TRUE) IS NULL
    );
DROP POLICY IF EXISTS p_audit_logs_insert_any ON audit_logs;
CREATE POLICY p_audit_logs_insert_any ON audit_logs
    FOR INSERT
    WITH CHECK (TRUE);
