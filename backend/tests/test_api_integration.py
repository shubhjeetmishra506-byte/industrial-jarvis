import atexit
import os
import tempfile

# Use isolated temporary SQLite DB for pytest integration verification
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
atexit.register(lambda: os.path.exists(_tmp_db.name) and os.unlink(_tmp_db.name))
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"
os.environ["APP_ENV"] = "development"
os.environ["SEED_ADMIN_PASSWORD"] = "TestAdminPass123!"

from fastapi.testclient import TestClient  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.seed import seed_demo_data  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.create_all(bind=engine)
with SessionLocal() as db_session:
    seed_demo_data(db_session)

client = TestClient(app)


def _auth_header(email: str, password: str) -> dict:
    res = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_and_seeded_ten_machines():
    res = client.get("/health")
    assert res.status_code == 200
    headers = _auth_header("admin@industrial-jarvis.local", "TestAdminPass123!")
    machines_res = client.get("/api/v1/machines", headers=headers)
    assert machines_res.status_code == 200
    assert len(machines_res.json()) == 10

    # Verify machine_health_scores snapshots are populated
    health_res = client.get("/api/v1/machines/1/health", headers=headers)
    assert health_res.status_code == 200
    assert len(health_res.json()["recent_snapshots"]) >= 1


def test_rbac_and_human_work_order_approval_gate():
    # Register a viewer account
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "viewer1@industrial-jarvis.local",
            "full_name": "Viewer One",
            "password": "ViewerPassword123!",
        },
    )
    assert reg.status_code == 201
    assert reg.json()["role"] == "viewer"

    viewer_headers = _auth_header("viewer1@industrial-jarvis.local", "ViewerPassword123!")
    admin_headers = _auth_header("admin@industrial-jarvis.local", "TestAdminPass123!")

    # Viewer cannot create a work order or view audit logs
    forbidden_wo = client.post(
        "/api/v1/work-orders",
        headers=viewer_headers,
        json={"machine_id": 1, "title": "Unauthorized WO", "priority": "High"},
    )
    assert forbidden_wo.status_code == 403

    forbidden_audit = client.get("/api/v1/audit-logs", headers=viewer_headers)
    assert forbidden_audit.status_code == 403

    # Admin creates a work order -> starts Pending Review
    created_wo = client.post(
        "/api/v1/work-orders",
        headers=admin_headers,
        json={
            "machine_id": 1,
            "title": "Inspect Bearing Race",
            "description": "High vibration excursion detected on spindle housing.",
            "related_sensor": "Vibration",
            "recommended_inspection": "Check bearing preload and run spectrum sweep.",
            "priority": "High",
        },
    )
    assert created_wo.status_code == 201
    wo_id = created_wo.json()["id"]
    assert created_wo.json()["approval_status"] == "pending_review"
    assert created_wo.json()["status"] == "Pending Review"

    # Cannot transition unapproved work order to In Progress
    blocked = client.patch(
        f"/api/v1/work-orders/{wo_id}/status",
        headers=admin_headers,
        json={"status": "In Progress"},
    )
    assert blocked.status_code == 409

    # Authorized human approval transitions Pending Review -> Approved
    approved = client.post(
        f"/api/v1/work-orders/{wo_id}/approve",
        headers=admin_headers,
        json={
            "decision": "approved",
            "approval_notes": "Approved for shift B maintenance window.",
        },
    )
    assert approved.status_code == 200
    assert approved.json()["approval_status"] == "approved"
    assert approved.json()["status"] == "Approved"

    # Authorized assignment transitions Approved -> Assigned
    assigned = client.post(
        f"/api/v1/work-orders/{wo_id}/assign",
        headers=admin_headers,
        json={"assigned_to_id": 1, "notes": "Assigned to Shift B lead."},
    )
    assert assigned.status_code == 200
    assert assigned.json()["status"] == "Assigned"

    # Execution transitions Assigned -> In Progress -> Completed
    started = client.patch(
        f"/api/v1/work-orders/{wo_id}/status",
        headers=admin_headers,
        json={"status": "In Progress"},
    )
    assert started.status_code == 200
    assert started.json()["status"] == "In Progress"

    completed = client.patch(
        f"/api/v1/work-orders/{wo_id}/status",
        headers=admin_headers,
        json={"status": "Completed"},
    )
    assert completed.status_code == 200
    assert completed.json()["status"] == "Completed"

    # Verify work_order_history captured creation, approval, assignment, started, and completed transitions
    history_res = client.get(f"/api/v1/work-orders/{wo_id}/history", headers=admin_headers)
    assert history_res.status_code == 200
    actions = [event["action"] for event in history_res.json()]
    assert {"created", "approved", "assigned", "started", "completed"}.issubset(set(actions))


def test_simulated_sensor_submission_and_jarvis_sql_guard():
    admin_headers = _auth_header("admin@industrial-jarvis.local", "TestAdminPass123!")

    sim_res = client.post(
        "/api/v1/sensors/readings",
        headers=admin_headers,
        json={
            "machine_id": 1,
            "temperature_c": 94.0,
            "vibration_mm_s": 7.8,
            "pressure_bar": 182.0,
            "rpm": 3500,
            "current_amps": 63.0,
            "is_simulated": True,
            "data_source": "simulated",
        },
    )
    assert sim_res.status_code == 201
    body = sim_res.json()
    assert body["reading"]["is_simulated"] is True
    assert body["simulation_notice"] is not None
    assert body["generated_alerts_count"] >= 1

    # JARVIS blocks arbitrary SQL intent and logs to assistant_conversations + audit_logs
    sql_block = client.post(
        "/api/v1/jarvis/query",
        headers=admin_headers,
        json={"query": "SELECT * FROM users;"},
    )
    assert sql_block.status_code == 200
    assert sql_block.json()["source"] == "policy-guard"
    assert sql_block.json()["sql_execution_permitted"] is False

    conv_res = client.get("/api/v1/jarvis/history", headers=admin_headers)
    assert conv_res.status_code == 200
    assert any(item["sql_execution_attempted"] is True for item in conv_res.json())

    audit_res = client.get("/api/v1/audit-logs", headers=admin_headers)
    assert audit_res.status_code == 200
    assert any(log["action"] == "jarvis.sql_blocked" for log in audit_res.json())

    # Verify ML model-info & ml-evaluate integration
    model_info_res = client.get("/api/v1/predictions/model-info", headers=admin_headers)
    assert model_info_res.status_code == 200
    assert "vibration_mm_s" in model_info_res.json()["feature_mismatch_notes"]["missing_or_mismatched_channels"]

    ml_eval_res = client.post(
        "/api/v1/predictions/ml-evaluate",
        headers=admin_headers,
        json={
            "machine_id": 1,
            "temperature_c": 88.0,
            "vibration_mm_s": 6.4,
            "pressure_bar": 168.0,
            "rpm": 3100,
            "current_amps": 56.0,
            "is_simulated": True,
        },
    )
    assert ml_eval_res.status_code == 200
    assert ml_eval_res.json()["is_simulated"] is True
    assert "does not guarantee" in ml_eval_res.json()["disclaimer"].lower()

