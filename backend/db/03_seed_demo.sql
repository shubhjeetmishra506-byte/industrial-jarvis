-- =============================================================================
-- INDUSTRIAL JARVIS - 10-Machine Demo Data Seed Script (PostgreSQL)
-- File: 03_seed_demo.sql
-- Prerequisite: Run 01_schema.sql first.
-- Security Note: No hardcoded usable passwords; bootstrap accounts use random
--                pgcrypto hashes until set via app registration or seed CLI.
-- Simulation Note: All seeded sensor_readings, machine_health_scores,
--                  ai_predictions, and alerts are explicitly flagged is_simulated=TRUE.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

BEGIN;

-- 1. Minimal operational user accounts (no unnecessary personal PII)
INSERT INTO users (email, full_name, hashed_password, role, is_active)
VALUES
    ('admin@industrial-jarvis.local',      'E. Thornton (Plant Admin)',           crypt(gen_random_uuid()::text, gen_salt('bf')), 'admin',      TRUE),
    ('supervisor@industrial-jarvis.local', 'M. Vance (Maintenance Supervisor)',   crypt(gen_random_uuid()::text, gen_salt('bf')), 'supervisor', TRUE),
    ('engineer@industrial-jarvis.local',   'R. Chen (Reliability Engineer)',      crypt(gen_random_uuid()::text, gen_salt('bf')), 'engineer',   TRUE),
    ('operator@industrial-jarvis.local',   'K. Patel (Line Operator)',            crypt(gen_random_uuid()::text, gen_salt('bf')), 'operator',   TRUE)
ON CONFLICT (email) DO NOTHING;

-- 2. Factories
INSERT INTO factories (code, name, location, timezone, manager_id)
SELECT 'PLT-04', 'Titan Precision Manufacturing — Plant 04', 'Detroit, MI', 'America/Detroit', u.id
FROM users u WHERE u.email = 'admin@industrial-jarvis.local'
ON CONFLICT (code) DO NOTHING;

INSERT INTO factories (code, name, location, timezone, manager_id)
SELECT 'PLT-07', 'Apex Turbine & Robotics — Plant 07', 'Austin, TX', 'America/Chicago', u.id
FROM users u WHERE u.email = 'supervisor@industrial-jarvis.local'
ON CONFLICT (code) DO NOTHING;

-- 3. 10 Industrial Machines across 2 factories & 4 zones
INSERT INTO machines (machine_code, name, machine_type, zone, production_line, status, health_score, failure_risk_pct, rul_hours, factory_id, last_maintenance_at)
SELECT v.code, v.name, v.mtype, v.zone, v.line, v.status, v.health, v.risk, v.rul, f.id, NOW() - (v.maint_days || ' days')::INTERVAL
FROM (
    VALUES
        ('PLT-04', 'CNC-101', '5-Axis Spindle Mill Alpha',   'CNC Machining Center',   'CNC Machining',       'Line A1', 'Healthy',   95.6,  6.4, 1991, 14),
        ('PLT-04', 'CNC-102', 'Precision Lathe Unit B2',     'Turning Center',         'CNC Machining',       'Line A1', 'Attention', 79.4, 29.9, 1326, 17),
        ('PLT-04', 'CNC-104', 'Gantry Milling Cell C4',      'Vertical Machining',     'CNC Machining',       'Line A2', 'Healthy',   93.2,  9.9, 1882, 20),
        ('PLT-04', 'PRS-201', 'Hydraulic Stamping Press H1', '800T Hydraulic Press',   'Stamping & Press',    'Line B1', 'High Risk', 29.0, 96.0,  144, 23),
        ('PLT-04', 'PRS-204', 'Servo Progressive Die P4',    'Servo Transfer Press',   'Stamping & Press',    'Line B1', 'Healthy',   94.8,  7.5, 1954, 26),
        ('PLT-04', 'PRS-207', 'Cold Forging Press F2',       'Mechanical Press',       'Stamping & Press',    'Line B2', 'Attention', 76.2, 34.5, 1210, 29),
        ('PLT-07', 'TRB-301', 'Centrifugal Compressor C1',   'Air & Gas Compressor',   'Thermal & Turbines',  'Line C1', 'High Risk', 27.6, 96.0,  129, 32),
        ('PLT-07', 'TRB-303', 'Heat Recovery Turbine T3',    'Steam Micro-Turbine',    'Thermal & Turbines',  'Line C1', 'Healthy',   92.1, 11.5, 1834, 35),
        ('PLT-07', 'RBT-401', '6-DOF Weld Arm W1',           'Articulated Spot Welder','Robotics & Assembly', 'Line D1', 'Healthy',   96.8,  4.6, 2047, 38),
        ('PLT-07', 'RBT-403', 'Palletizer Gantry R3',        'Heavy Payload Robot',    'Robotics & Assembly', 'Line D1', 'High Risk', 49.4, 73.4,  465, 41)
) AS v(fcode, code, name, mtype, zone, line, status, health, risk, rul, maint_days)
JOIN factories f ON f.code = v.fcode
ON CONFLICT (machine_code) DO NOTHING;

-- 4. Labeled simulated sensor telemetry (only if sensor_readings is empty)
INSERT INTO sensor_readings (machine_id, temperature_c, vibration_mm_s, pressure_bar, rpm, current_amps, is_simulated, data_source, recorded_at)
SELECT m.id, t.temp, t.vib, t.press, t.rpm, t.amps, TRUE, 'simulated', NOW() - INTERVAL '15 minutes'
FROM (
    VALUES
        ('CNC-101', 58.2, 1.45, 112.4, 4200, 31.5),
        ('CNC-102', 79.4, 5.10, 118.0, 3650, 46.2),
        ('CNC-104', 61.0, 1.78, 108.5, 3900, 33.4),
        ('PRS-201', 92.4, 7.35, 179.5, 1450, 64.2),
        ('PRS-204', 64.2, 1.92, 142.0, 1820, 41.5),
        ('PRS-207', 81.2, 5.20, 164.2, 1680, 53.6),
        ('TRB-301', 94.1, 6.85, 186.0, 5400, 61.4),
        ('TRB-303', 68.5, 1.85, 152.0, 4850, 42.0),
        ('RBT-401', 55.4, 1.38,  96.0, 2600, 29.8),
        ('RBT-403', 87.5, 6.10, 104.2, 2250, 59.4)
) AS t(code, temp, vib, press, rpm, amps)
JOIN machines m ON m.machine_code = t.code
WHERE NOT EXISTS (SELECT 1 FROM sensor_readings);

-- 5. Initial machine_health_scores snapshots
INSERT INTO machine_health_scores (machine_id, sensor_reading_id, health_score, thermal_score, vibration_score, pressure_score, electrical_score, status, active_breaches, is_simulated, evaluated_at)
SELECT
    m.id,
    sr.id,
    m.health_score,
    CASE WHEN m.status = 'High Risk' THEN 48.0 WHEN m.status = 'Attention' THEN 78.0 ELSE 97.0 END,
    CASE WHEN m.status = 'High Risk' THEN 42.0 WHEN m.status = 'Attention' THEN 74.0 ELSE 96.5 END,
    CASE WHEN m.status = 'High Risk' THEN 65.0 ELSE 98.0 END,
    CASE WHEN m.status = 'High Risk' THEN 62.0 ELSE 97.5 END,
    m.status,
    CASE WHEN m.status = 'High Risk' THEN '["Simulated threshold breach"]'::jsonb ELSE '[]'::jsonb END,
    TRUE,
    NOW()
FROM machines m
LEFT JOIN LATERAL (
    SELECT id FROM sensor_readings s WHERE s.machine_id = m.id ORDER BY s.recorded_at DESC LIMIT 1
) sr ON TRUE
WHERE NOT EXISTS (SELECT 1 FROM machine_health_scores);

-- 6. AI Predictions with model_version and evaluation_metadata
INSERT INTO ai_predictions (machine_id, sensor_reading_id, model_name, model_version, failure_prob_7d, failure_prob_30d, failure_prob_90d, estimated_rul_hours, confidence_pct, primary_failure_mode, recommended_action, evaluation_metadata, is_simulated)
SELECT
    m.id,
    sr.id,
    'jarvis-hybrid-rul',
    'v2.4.0',
    ROUND((m.failure_risk_pct * 0.42)::numeric, 1)::double precision,
    m.failure_risk_pct,
    LEAST(99.2, ROUND((m.failure_risk_pct * 1.35)::numeric, 1))::double precision,
    m.rul_hours,
    92.5,
    CASE
        WHEN m.zone = 'CNC Machining' THEN 'Spindle Bearing Outer-Race Spalling'
        WHEN m.zone = 'Stamping & Press' THEN 'Hydraulic Valve Seal Degradation & Cavitation'
        WHEN m.zone = 'Thermal & Turbines' THEN 'Impeller Blade Imbalance & Thermal Fatigue'
        ELSE 'Harmonic Drive Gear Backlash Wear'
    END,
    CASE
        WHEN m.status = 'High Risk' THEN 'Require supervisor approval for immediate bearing/seal inspection and 25% load derating.'
        WHEN m.status = 'Attention' THEN 'Schedule preventive lubrication check within 72 hours.'
        ELSE 'Maintain standard predictive telemetry monitoring cadence.'
    END,
    jsonb_build_object('zone', m.zone, 'is_simulated', TRUE, 'calibration', 'iso-10816-class3'),
    TRUE
FROM machines m
LEFT JOIN LATERAL (
    SELECT id FROM sensor_readings s WHERE s.machine_id = m.id ORDER BY s.recorded_at DESC LIMIT 1
) sr ON TRUE
WHERE NOT EXISTS (SELECT 1 FROM ai_predictions);

-- 7. Simulated alerts covering all 6 sensor/AI categories & 4 severities
INSERT INTO alerts (machine_id, sensor_reading_id, severity, status, metric, measured_value, threshold_value, message, is_simulated)
SELECT
    m.id,
    sr.id,
    v.severity,
    v.status,
    v.metric,
    v.measured_val,
    v.threshold_val,
    v.msg,
    TRUE
FROM (
    VALUES
        ('PRS-201', 'Critical', 'Active',   'Vibration',   '8.74 mm/s',  '5.50 mm/s', '[SIMULATED TELEMETRY] Abnormal harmonic vibration spike on main ram guideway.'),
        ('TRB-301', 'Critical', 'Active',   'Temperature', '98.8 C',     '85.0 C',    '[SIMULATED TELEMETRY] High temperature on discharge stage bearing.'),
        ('RBT-403', 'Critical', 'Active',   'AI Risk',     '73.4 %',     '65.0 %',    '[SIMULATED TELEMETRY] AI-generated risk notification: 30d failure risk exceeded threshold.'),
        ('TRB-301', 'High',     'Reviewed', 'Pressure',    '186.2 bar',  '175.0 bar', '[SIMULATED TELEMETRY] Pressure anomaly surge on interstage bypass valve.'),
        ('PRS-201', 'High',     'Active',   'Current',     '68.3 A',     '58.0 A',    '[SIMULATED TELEMETRY] High current draw on Phase-B hydraulic drive motor.'),
        ('CNC-102', 'Medium',   'Active',   'RPM',         '4680 RPM',   '4500 RPM',  '[SIMULATED TELEMETRY] Unusual RPM oscillation during high-speed spindle pass.'),
        ('PRS-207', 'Low',      'Resolved', 'Temperature', '81.2 C',     '80.0 C',    '[SIMULATED TELEMETRY] Minor oil sump thermal drift cleared after damper tune.')
) AS v(code, severity, status, metric, measured_val, threshold_val, msg)
JOIN machines m ON m.machine_code = v.code
LEFT JOIN LATERAL (
    SELECT id FROM sensor_readings s WHERE s.machine_id = m.id ORDER BY s.recorded_at DESC LIMIT 1
) sr ON TRUE
WHERE NOT EXISTS (SELECT 1 FROM alerts);

-- 8. Maintenance work orders (Pending Review + Assigned sample with history)
INSERT INTO maintenance_work_orders (
    machine_id, alert_id, title, description, related_sensor, recommended_inspection,
    priority, status, approval_status, requested_by_id, estimated_hours, scheduled_inspection, due_date
)
SELECT
    m.id,
    a.id,
    'Inspect ' || m.name || ' (' || m.machine_code || ')',
    'Triggered by simulated ' || a.metric || ' alert. Requires authorized supervisor review before assignment.',
    a.metric,
    'Perform lock-out/tag-out, calibrate ' || a.metric || ' transducer, and inspect primary assembly.',
    'Critical',
    'Pending Review',
    'pending_review',
    eng.id,
    6.0,
    NOW() + INTERVAL '1 day',
    NOW() + INTERVAL '2 days'
FROM machines m
JOIN alerts a ON a.machine_id = m.id AND a.severity = 'Critical'
JOIN users eng ON eng.email = 'engineer@industrial-jarvis.local'
WHERE m.machine_code IN ('PRS-201', 'TRB-301')
  AND NOT EXISTS (SELECT 1 FROM maintenance_work_orders wo WHERE wo.machine_id = m.id);

INSERT INTO maintenance_work_orders (
    machine_id, alert_id, title, description, related_sensor, recommended_inspection,
    priority, status, approval_status, requested_by_id, approved_by_id, assigned_by_id,
    assigned_to_id, estimated_hours, scheduled_inspection, due_date, approved_at, assigned_at, approval_notes
)
SELECT
    m.id,
    a.id,
    'Harmonic Gear Inspection on ' || m.machine_code,
    'Approved and assigned preventive inspection on robotics payload axis.',
    'AI Risk',
    'Inspect Axis-3 harmonic reducer backlash and servo torque curve.',
    'High',
    'Assigned',
    'approved',
    eng.id,
    sup.id,
    sup.id,
    op.id,
    4.0,
    NOW() + INTERVAL '1 day',
    NOW() + INTERVAL '1 day',
    NOW(),
    NOW(),
    'Approved and assigned by plant supervisor for Shift B maintenance window.'
FROM machines m
JOIN alerts a ON a.machine_id = m.id
JOIN users eng ON eng.email = 'engineer@industrial-jarvis.local'
JOIN users sup ON sup.email = 'supervisor@industrial-jarvis.local'
JOIN users op  ON op.email  = 'operator@industrial-jarvis.local'
WHERE m.machine_code = 'RBT-403'
  AND NOT EXISTS (SELECT 1 FROM maintenance_work_orders wo WHERE wo.machine_id = m.id);

-- 9. Work order approval & transition history
INSERT INTO work_order_history (work_order_id, actor_id, action, previous_status, new_status, previous_approval_status, new_approval_status, notes)
SELECT
    wo.id,
    wo.requested_by_id,
    'created',
    NULL,
    'Pending Review',
    NULL,
    'pending_review',
    'Initial work order drafted from simulated predictive alert.'
FROM maintenance_work_orders wo
WHERE NOT EXISTS (SELECT 1 FROM work_order_history h WHERE h.work_order_id = wo.id AND h.action = 'created');

INSERT INTO work_order_history (work_order_id, actor_id, action, previous_status, new_status, previous_approval_status, new_approval_status, notes)
SELECT
    wo.id,
    wo.approved_by_id,
    'approved',
    'Pending Review',
    'Approved',
    'pending_review',
    'approved',
    wo.approval_notes
FROM maintenance_work_orders wo
WHERE wo.approval_status = 'approved'
  AND NOT EXISTS (SELECT 1 FROM work_order_history h WHERE h.work_order_id = wo.id AND h.action = 'approved');

INSERT INTO work_order_history (work_order_id, actor_id, action, previous_status, new_status, previous_approval_status, new_approval_status, notes)
SELECT
    wo.id,
    wo.assigned_by_id,
    'assigned',
    'Approved',
    'Assigned',
    'approved',
    'approved',
    'Assigned to shift operator for scheduled inspection window.'
FROM maintenance_work_orders wo
WHERE wo.status IN ('Assigned', 'In Progress', 'Completed')
  AND NOT EXISTS (SELECT 1 FROM work_order_history h WHERE h.work_order_id = wo.id AND h.action = 'assigned');

-- 10. JARVIS assistant conversation history (read-only ORM snapshot, SQL disabled)
INSERT INTO assistant_conversations (session_id, user_id, machine_id, user_prompt, assistant_response, response_source, referenced_machines, contains_simulated_data, sql_execution_attempted)
SELECT
    'sess-demo-bootstrap',
    eng.id,
    m.id,
    'Which high-risk machines need supervisor work order approval first?',
    'PRS-201 (96.0% risk, 144h RUL) and TRB-301 (96.0% risk, 129h RUL) require immediate supervisor approval based on simulated telemetry.',
    'deterministic-orm-engine',
    '["PRS-201", "TRB-301", "RBT-403"]'::jsonb,
    TRUE,
    FALSE
FROM users eng
JOIN machines m ON m.machine_code = 'PRS-201'
WHERE eng.email = 'engineer@industrial-jarvis.local'
  AND NOT EXISTS (SELECT 1 FROM assistant_conversations);

-- 11. Initial audit_logs record
INSERT INTO audit_logs (actor_id, actor_role, action, resource_type, resource_id, outcome, details)
SELECT
    adm.id,
    'admin',
    'database.sql_demo_seeded',
    'machines',
    '10',
    'success',
    '{"factories": 2, "machines": 10, "is_simulated": true}'::jsonb
FROM users adm
WHERE adm.email = 'admin@industrial-jarvis.local'
  AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE action = 'database.sql_demo_seeded');

COMMIT;
