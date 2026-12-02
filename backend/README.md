# Industrial JARVIS — Python FastAPI Backend

Production FastAPI backend for the **Industrial JARVIS AI-Based Predictive Maintenance System** using SQLAlchemy 2.0, PostgreSQL / Supabase PostgreSQL, Alembic migrations, Pydantic v2 validation, and JWT role-based authentication.

## Project Structure

- `app/main.py` — FastAPI application, Swagger/OpenAPI docs (`/docs`), CORS, and global sanitized exception handlers
- `app/core/` — Pydantic environment settings, bcrypt + PyJWT utilities, exception handlers
- `app/db/` — SQLAlchemy session/engine, `Base`, and 10-machine demo seeder (`seed.py`)
- `app/models/entities.py` — Relational models (`User`, `Factory`, `Machine`, `SensorReading`, `MachineHealthScore`, `Prediction`, `Alert`, `WorkOrder` -> `maintenance_work_orders`, `WorkOrderHistory`, `AssistantConversation`, `AuditLog`)
- `app/schemas/` — Pydantic v2 request/response contracts
- `app/services/` — Predictive health scoring, What-If stress simulator, formula-safe CSV builder, audit logger, and read-only ORM JARVIS service
- `app/api/v1/endpoints/` — Auth, Users/Roles, Factories, Machines & Health, Sensors, Predictions, Alerts, Work Orders & History, Analytics, CSV Reports, JARVIS Assistant, and Audit Logs
- `alembic/` — PostgreSQL database migrations
- `db/` — Pure PostgreSQL SQL scripts (`01_schema.sql`, `02_security.sql`, `03_seed_demo.sql`) and FastAPI connection guide

## Setup Commands

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `.env` with your PostgreSQL or Supabase connection string and generate a JWT secret:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(48))"
```

### Run Database Migrations & Seed 10 Demo Machines

```bash
alembic upgrade head
python3 -m app.db.seed
```

Note: `seed.py` seeds 2 factories, 3 demo role accounts, **10 industrial machines**, and explicitly labeled simulated telemetry (`is_simulated=True`, `data_source="simulated"`). If `SEED_ADMIN_PASSWORD` is omitted in `.env`, the seeder generates and prints a one-time bootstrap password in the terminal.

### Start the FastAPI Server

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`
- OpenAPI JSON: `http://localhost:8000/openapi.json`

## API Testing Instructions

### 1. Run Automated Unit & Integration Tests

```bash
# Pure predictive engine & security guard tests
python3 -m unittest discover -s tests -p "test_maintenance_engine.py"

# Full FastAPI integration tests (uses isolated temp SQLite DB)
pytest -v
```

### 2. Test Endpoints via `curl`

```bash
# 1. Login and capture JWT
TOKEN=$(curl -s -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@industrial-jarvis.local","password":"YOUR_SEED_PASSWORD"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")

# 2. Fetch dashboard analytics
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/v1/analytics/overview

# 3. Submit labeled simulated sensor reading
curl -X POST http://localhost:8000/api/v1/sensors/readings \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"machine_id":1,"temperature_c":89.5,"vibration_mm_s":6.4,"pressure_bar":160.0,"rpm":3200,"current_amps":54.0,"is_simulated":true,"data_source":"simulated"}'

# 4. Create & approve a work order (human approval gate)
curl -X POST http://localhost:8000/api/v1/work-orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"machine_id":1,"title":"Inspect Spindle Bearing","priority":"Critical"}'

curl -X POST http://localhost:8000/api/v1/work-orders/1/approve \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"decision":"approved","assigned_to_id":1,"approval_notes":"Approved for Shift B"}'

# 5. Download CSV report
curl -H "Authorization: Bearer $TOKEN" -OJ "http://localhost:8000/api/v1/reports/csv?report_type=machines"
```
