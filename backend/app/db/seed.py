from datetime import datetime, timedelta, timezone
import os
import secrets

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models.entities import (
    Alert,
    AssistantConversation,
    AuditLog,
    Factory,
    Machine,
    MachineHealthScore,
    Prediction,
    SensorReading,
    User,
    WorkOrder,
    WorkOrderHistory,
)
from app.services.maintenance_engine import evaluate_telemetry_health

DEMO_MACHINES = [
    ("CNC-101", "5-Axis Spindle Mill Alpha", "CNC Machining Center", "CNC Machining", "Line A1", 58.2, 1.45, 112.4, 4200, 31.5),
    ("CNC-102", "Precision Lathe Unit B2", "Turning Center", "CNC Machining", "Line A1", 79.4, 5.10, 118.0, 3650, 46.2),
    ("CNC-104", "Gantry Milling Cell C4", "Vertical Machining", "CNC Machining", "Line A2", 61.0, 1.78, 108.5, 3900, 33.4),
    ("PRS-201", "Hydraulic Stamping Press H1", "800T Hydraulic Press", "Stamping & Press", "Line B1", 92.4, 7.35, 179.5, 1450, 64.2),
    ("PRS-204", "Servo Progressive Die P4", "Servo Transfer Press", "Stamping & Press", "Line B1", 64.2, 1.92, 142.0, 1820, 41.5),
    ("PRS-207", "Cold Forging Press F2", "Mechanical Press", "Stamping & Press", "Line B2", 81.2, 5.20, 164.2, 1680, 53.6),
    ("TRB-301", "Centrifugal Compressor C1", "Air & Gas Compressor", "Thermal & Turbines", "Line C1", 94.1, 6.85, 186.0, 5400, 61.4),
    ("TRB-303", "Heat Recovery Turbine T3", "Steam Micro-Turbine", "Thermal & Turbines", "Line C1", 68.5, 1.85, 152.0, 4850, 42.0),
    ("RBT-401", "6-DOF Weld Arm W1", "Articulated Spot Welder", "Robotics & Assembly", "Line D1", 55.4, 1.38, 96.0, 2600, 29.8),
    ("RBT-403", "Palletizer Gantry R3", "Heavy Payload Robot", "Robotics & Assembly", "Line D1", 87.5, 6.10, 104.2, 2250, 59.4),
]


def seed_demo_data(db: Session) -> None:
    existing_machines = db.scalar(select(func.count()).select_from(Machine)) or 0
    if existing_machines > 0:
        print("Database already contains machines; skipping demo seed.")
        return

    admin_password = settings.SEED_ADMIN_PASSWORD or os.getenv("SEED_ADMIN_PASSWORD")
    generated_notice = None
    if not admin_password:
        admin_password = secrets.token_urlsafe(16)
        generated_notice = f"Generated one-time bootstrap admin password: {admin_password}"

    admin_user = db.scalar(select(User).where(User.email == settings.SEED_ADMIN_EMAIL.lower()))
    if not admin_user:
        admin_user = User(
            email=settings.SEED_ADMIN_EMAIL.lower(),
            full_name="E. Thornton (Plant Admin)",
            hashed_password=hash_password(admin_password),
            role="admin",
            is_active=True,
        )
        db.add(admin_user)
        db.flush()

    supervisor_user = db.scalar(
        select(User).where(User.email == "supervisor@industrial-jarvis.local")
    )
    if not supervisor_user:
        supervisor_user = User(
            email="supervisor@industrial-jarvis.local",
            full_name="M. Vance (Maintenance Supervisor)",
            hashed_password=hash_password(secrets.token_urlsafe(16)),
            role="supervisor",
            is_active=True,
        )
        db.add(supervisor_user)
        db.flush()

    engineer_user = db.scalar(
        select(User).where(User.email == "engineer@industrial-jarvis.local")
    )
    if not engineer_user:
        engineer_user = User(
            email="engineer@industrial-jarvis.local",
            full_name="R. Chen (Reliability Engineer)",
            hashed_password=hash_password(secrets.token_urlsafe(16)),
            role="engineer",
            is_active=True,
        )
        db.add(engineer_user)
        db.flush()

    factory_1 = Factory(
        code="PLT-04",
        name="Titan Precision Manufacturing — Plant 04",
        location="Detroit, MI",
        timezone="America/Detroit",
        manager_id=admin_user.id,
    )
    factory_2 = Factory(
        code="PLT-07",
        name="Apex Turbine & Robotics — Plant 07",
        location="Austin, TX",
        timezone="America/Chicago",
        manager_id=supervisor_user.id,
    )
    db.add_all([factory_1, factory_2])
    db.flush()

    now = datetime.now(timezone.utc)
    seeded_machines = []
    for idx, spec in enumerate(DEMO_MACHINES):
        code, name, m_type, zone, line, temp, vib, press, rpm, amps = spec
        target_factory = factory_1 if idx < 6 else factory_2

        evaluation = evaluate_telemetry_health(
            temperature_c=temp,
            vibration_mm_s=vib,
            pressure_bar=press,
            rpm=rpm,
            current_amps=amps,
            zone=zone,
        )

        machine = Machine(
            machine_code=code,
            name=name,
            machine_type=m_type,
            zone=zone,
            production_line=line,
            status=evaluation.status,
            health_score=evaluation.health_score,
            failure_risk_pct=evaluation.failure_risk_30d,
            rul_hours=evaluation.rul_hours,
            factory_id=target_factory.id,
            last_maintenance_at=now - timedelta(days=14 + idx * 3),
        )
        db.add(machine)
        db.flush()
        seeded_machines.append(machine)

        latest_reading = None
        for step in range(6):
            offset_hours = (5 - step) * 4
            drift = step * 0.25 if evaluation.status != "Healthy" else step * 0.05
            reading = SensorReading(
                machine_id=machine.id,
                temperature_c=round(temp - 1.5 + drift, 1),
                vibration_mm_s=round(max(0.5, vib - 0.3 + drift * 0.12), 2),
                pressure_bar=round(press - 1.0 + drift * 0.4, 1),
                rpm=rpm,
                current_amps=round(amps - 0.8 + drift * 0.3, 1),
                is_simulated=True,
                data_source="simulated",
                recorded_at=now - timedelta(hours=offset_hours),
            )
            db.add(reading)
            db.flush()
            latest_reading = reading

        db.add(
            MachineHealthScore(
                machine_id=machine.id,
                sensor_reading_id=latest_reading.id if latest_reading else None,
                health_score=evaluation.health_score,
                thermal_score=evaluation.thermal_score,
                vibration_score=evaluation.vibration_score,
                pressure_score=evaluation.pressure_score,
                electrical_score=evaluation.electrical_score,
                status=evaluation.status,
                active_breaches=evaluation.breaches,
                is_simulated=True,
                evaluated_at=now,
            )
        )

        prediction = Prediction(
            machine_id=machine.id,
            sensor_reading_id=latest_reading.id if latest_reading else None,
            model_name=evaluation.model_name,
            model_version=evaluation.model_version,
            failure_prob_7d=evaluation.failure_risk_7d,
            failure_prob_30d=evaluation.failure_risk_30d,
            failure_prob_90d=evaluation.failure_risk_90d,
            estimated_rul_hours=evaluation.rul_hours,
            confidence_pct=92.5,
            primary_failure_mode=evaluation.primary_failure_mode,
            recommended_action=evaluation.recommended_action,
            evaluation_metadata=evaluation.evaluation_metadata,
            is_simulated=True,
        )
        db.add(prediction)

        if evaluation.breaches:
            first_metric = evaluation.breaches[0].split(" ")[0]
            first_alert = Alert(
                machine_id=machine.id,
                sensor_reading_id=latest_reading.id if latest_reading else None,
                severity="Critical" if evaluation.status == "High Risk" else "High",
                status="Active",
                metric=first_metric,
                measured_value=evaluation.breaches[0],
                threshold_value="Calibrated limit",
                message=f"[SIMULATED TELEMETRY] {evaluation.breaches[0]} on {code}",
                is_simulated=True,
            )
            db.add(first_alert)
            db.flush()

            wo = WorkOrder(
                machine_id=machine.id,
                alert_id=first_alert.id,
                title=f"Inspect {name} ({code})",
                description=evaluation.recommended_action,
                related_sensor=first_metric,
                recommended_inspection=f"Perform LOTO and verify {first_metric} tolerances on {code}.",
                priority="Critical" if evaluation.status == "High Risk" else "High",
                status="Pending Review",
                approval_status="pending_review",
                requested_by_id=engineer_user.id,
                estimated_hours=6.0 if evaluation.status == "High Risk" else 3.5,
                scheduled_inspection=now + timedelta(days=2),
                due_date=now + timedelta(days=2),
            )
            db.add(wo)
            db.flush()

            db.add(
                WorkOrderHistory(
                    work_order_id=wo.id,
                    actor_id=engineer_user.id,
                    action="created",
                    previous_status=None,
                    new_status="Pending Review",
                    previous_approval_status=None,
                    new_approval_status="pending_review",
                    notes="Auto-drafted from simulated threshold breach; awaiting supervisor approval.",
                )
            )

    db.add(
        AssistantConversation(
            session_id="sess-demo-bootstrap",
            user_id=engineer_user.id,
            machine_id=seeded_machines[3].id if len(seeded_machines) > 3 else None,
            user_prompt="Summarize highest failure-risk assets requiring immediate review.",
            assistant_response=(
                "Priority review required for PRS-201 and TRB-301 based on simulated thermal and vibration breaches. "
                "Pending work orders await authorized supervisor approval."
            ),
            response_source="deterministic-orm-engine",
            referenced_machines=["PRS-201", "TRB-301", "RBT-403"],
            contains_simulated_data=True,
            sql_execution_attempted=False,
        )
    )
    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_role="admin",
            action="database.demo_seeded",
            resource_type="machines",
            resource_id="10",
            outcome="success",
            details={"factories": 2, "machines": len(DEMO_MACHINES), "is_simulated": True},
        )
    )

    db.commit()
    print(f"Seeded 2 factories and {len(DEMO_MACHINES)} machines across all 11 tables.")
    if generated_notice:
        print(generated_notice)


if __name__ == "__main__":
    with SessionLocal() as session:
        seed_demo_data(session)
