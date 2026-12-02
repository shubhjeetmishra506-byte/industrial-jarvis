-- =============================================================================
-- INDUSTRIAL JARVIS - PostgreSQL Migration 04 (Alerts & Work Order Workflow)
-- File: 04_migration_prompt7.sql
-- Upgrades alerts (Low/Medium/High/Critical + Reviewed) and maintenance_work_orders
-- (Pending Review -> Approved -> Assigned -> In Progress -> Completed).
-- =============================================================================

BEGIN;

-- 1. Alerts table upgrades
ALTER TABLE alerts RENAME COLUMN acknowledged_by_id TO reviewed_by_id;
ALTER TABLE alerts RENAME COLUMN acknowledged_at TO reviewed_at;

ALTER TABLE alerts DROP CONSTRAINT IF EXISTS chk_alerts_severity;
ALTER TABLE alerts DROP CONSTRAINT IF EXISTS chk_alerts_status;

UPDATE alerts SET severity = 'Low' WHERE severity = 'Info';
UPDATE alerts SET severity = 'Medium' WHERE severity IN ('Warning', 'Advisory');
UPDATE alerts SET status = 'Reviewed' WHERE status = 'Acknowledged';

ALTER TABLE alerts
    ADD CONSTRAINT chk_alerts_severity CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')),
    ADD CONSTRAINT chk_alerts_status CHECK (status IN ('Active', 'Reviewed', 'Resolved')),
    ADD CONSTRAINT chk_alerts_metric CHECK (
        metric IN ('Temperature', 'Vibration', 'Pressure', 'RPM', 'Current', 'AI Risk')
    );

CREATE INDEX IF NOT EXISTS ix_alerts_metric ON alerts (metric);

-- 2. Maintenance Work Orders workflow upgrades
ALTER TABLE maintenance_work_orders
    ADD COLUMN IF NOT EXISTS related_sensor VARCHAR(64) NOT NULL DEFAULT 'General',
    ADD COLUMN IF NOT EXISTS recommended_inspection TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS scheduled_inspection TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS assigned_by_id INTEGER NULL REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ NULL;

ALTER TABLE maintenance_work_orders DROP CONSTRAINT IF EXISTS chk_wo_status;
ALTER TABLE maintenance_work_orders DROP CONSTRAINT IF EXISTS chk_wo_approval_status;
ALTER TABLE maintenance_work_orders DROP CONSTRAINT IF EXISTS chk_wo_execution_requires_approval;

UPDATE maintenance_work_orders SET approval_status = 'pending_review' WHERE approval_status = 'pending_approval';
UPDATE maintenance_work_orders SET status = 'Pending Review' WHERE status = 'Open';
UPDATE maintenance_work_orders SET status = 'Assigned' WHERE status = 'Scheduled';
UPDATE maintenance_work_orders SET status = 'Rejected' WHERE status = 'Cancelled';
UPDATE maintenance_work_orders SET scheduled_inspection = due_date WHERE scheduled_inspection IS NULL AND due_date IS NOT NULL;

ALTER TABLE maintenance_work_orders
    ALTER COLUMN status SET DEFAULT 'Pending Review',
    ALTER COLUMN approval_status SET DEFAULT 'pending_review';

ALTER TABLE maintenance_work_orders
    ADD CONSTRAINT chk_wo_status CHECK (
        status IN ('Pending Review', 'Approved', 'Assigned', 'In Progress', 'Completed', 'Rejected')
    ),
    ADD CONSTRAINT chk_wo_approval_status CHECK (
        approval_status IN ('pending_review', 'approved', 'rejected')
    ),
    ADD CONSTRAINT chk_wo_related_sensor CHECK (
        related_sensor IN ('Temperature', 'Vibration', 'Pressure', 'RPM', 'Current', 'AI Risk', 'General')
    ),
    ADD CONSTRAINT chk_wo_approval_required_before_dispatch CHECK (
        status NOT IN ('Approved', 'Assigned', 'In Progress', 'Completed')
        OR (approval_status = 'approved' AND approved_by_id IS NOT NULL)
    ),
    ADD CONSTRAINT chk_wo_assignment_required_before_execution CHECK (
        status NOT IN ('Assigned', 'In Progress', 'Completed')
        OR assigned_to_id IS NOT NULL
    );

-- 3. Work order history action constraint expansion
ALTER TABLE work_order_history DROP CONSTRAINT IF EXISTS chk_woh_action;
ALTER TABLE work_order_history
    ADD CONSTRAINT chk_woh_action CHECK (
        action IN ('created', 'approved', 'rejected', 'assigned', 'started', 'completed', 'status_changed')
    );

COMMIT;
