# Industrial JARVIS — PostgreSQL Database Architecture & FastAPI Integration

## Overview of the 11 PostgreSQL Tables

1. **`users`** — Minimal operational identity (`id`, `email`, `full_name`, `hashed_password`, `role`, `is_active`, `created_at`, `updated_at`). Excludes personal PII (no phone numbers, addresses, birthdates, or government IDs).
2. **`factories`** — Multi-plant registry (`code`, `name`, `location`, `timezone`, `manager_id -> users.id`).
3. **`machines`** — Physical assets per factory (`machine_code`, `zone`, `production_line`, `status`, `health_score`, `failure_risk_pct`, `rul_hours`, `factory_id -> factories.id`).
4. **`sensor_readings`** — Time-series telemetry (`temperature_c`, `vibration_mm_s`, `pressure_bar`, `rpm`, `current_amps`, `is_simulated`, `data_source`, `recorded_at`) indexed by `(machine_id, recorded_at DESC)`.
5. **`machine_health_scores`** — Component-level health evaluation snapshots (`health_score`, `thermal_score`, `vibration_score`, `pressure_score`, `electrical_score`, `active_breaches` JSONB, `evaluated_at`) linked to `machines` and `sensor_readings`.
6. **`ai_predictions`** — Model outputs with `model_name`, `model_version`, `failure_prob_7d/30d/90d`, `estimated_rul_hours`, `confidence_pct`, and `evaluation_metadata` JSONB.
7. **`alerts`** — Threshold/anomaly alerts linked to `machines`, `sensor_readings`, and acknowledging `users`.
8. **`maintenance_work_orders`** — Maintenance tasks with a database-level `CHECK` constraint (`chk_wo_execution_requires_approval`) prohibiting `Scheduled`, `In Progress`, or `Completed` states unless `approval_status = 'approved'`, `approved_by_id IS NOT NULL`, and `assigned_to_id IS NOT NULL`.
9. **`work_order_history`** — Append-only audit trail of work order creation, approvals, rejections, assignments, and status changes.
10. **`assistant_conversations`** — Safe storage for JARVIS user prompts, grounded responses, referenced machines JSONB, simulation flag, and `sql_execution_attempted` marker.
11. **`audit_logs`** — Append-only security & compliance event log (`actor_id`, `actor_role`, `action`, `resource_type`, `resource_id`, `outcome`, `details` JSONB).

## Applying the PostgreSQL SQL Scripts Directly

```bash
psql "$DATABASE_URL" -f backend/db/01_schema.sql
psql "$DATABASE_URL" -f backend/db/02_security.sql
psql "$DATABASE_URL" -f backend/db/03_seed_demo.sql
```

Or manage schema migrations and demo seeding through Alembic + Python:

```bash
cd backend
alembic upgrade head
python3 -m app.db.seed
```

## Connecting PostgreSQL to FastAPI

1. **Environment Configuration (`app/core/config.py`)**: Load `DATABASE_URL` via Pydantic `BaseSettings` from `.env` (for Supabase PostgreSQL, include `?sslmode=require`).
2. **Engine & Session Pool (`app/db/session.py`)**:
   - `create_engine(settings.DATABASE_URL, pool_pre_ping=True, pool_size=10, max_overflow=20)` creates a thread-safe SQLAlchemy 2.0 connection pool.
   - `SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)` creates per-request transactions.
3. **Request-Scoped Dependency (`app/api/deps.py`)**:
   - `get_db()` yields a `Session` to each FastAPI route via `db: Session = Depends(get_db)` and guarantees `db.close()` in a `finally` block.
   - All queries use parameterized SQLAlchemy ORM statements (`select(...)`, `.where(...)`), preventing SQL injection and keeping JARVIS strictly read-only.
