from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_roles
from app.core.config import settings
from app.models.entities import (
    Alert,
    Machine,
    MachineHealthScore,
    Prediction,
    SensorReading,
    User,
)
from app.schemas.sensor import (
    SensorHistoryResponse,
    SensorReadingCreateRequest,
    SensorSubmissionResponse,
)
from app.services.maintenance_engine import evaluate_telemetry_health

router = APIRouter(prefix="/sensors", tags=["Sensor Telemetry"])


@router.post(
    "/readings",
    response_model=SensorSubmissionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit sensor telemetry reading and trigger real-time health, prediction & alert evaluation",
)
def submit_sensor_reading(
    payload: SensorReadingCreateRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "supervisor", "engineer", "operator")),
):
    machine = db.scalar(select(Machine).where(Machine.id == payload.machine_id))
    if not machine:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Machine not found.",
        )

    is_sim = payload.is_simulated or payload.data_source == "simulated"
    source_label = "simulated" if is_sim else "hardware_telemetry"

    reading = SensorReading(
        machine_id=machine.id,
        temperature_c=payload.temperature_c,
        vibration_mm_s=payload.vibration_mm_s,
        pressure_bar=payload.pressure_bar,
        rpm=payload.rpm,
        current_amps=payload.current_amps,
        is_simulated=is_sim,
        data_source=source_label,
    )
    db.add(reading)
    db.flush()

    evaluation = evaluate_telemetry_health(
        temperature_c=payload.temperature_c,
        vibration_mm_s=payload.vibration_mm_s,
        pressure_bar=payload.pressure_bar,
        rpm=payload.rpm,
        current_amps=payload.current_amps,
        zone=machine.zone,
        max_temp=settings.MAX_TEMPERATURE_C,
        max_vib=settings.MAX_VIBRATION_MM_S,
        max_press=settings.MAX_PRESSURE_BAR,
        max_amps=settings.MAX_CURRENT_AMPS,
    )

    machine.health_score = evaluation.health_score
    machine.failure_risk_pct = evaluation.failure_risk_30d
    machine.rul_hours = evaluation.rul_hours
    machine.status = evaluation.status

    health_snapshot = MachineHealthScore(
        machine_id=machine.id,
        sensor_reading_id=reading.id,
        health_score=evaluation.health_score,
        thermal_score=evaluation.thermal_score,
        vibration_score=evaluation.vibration_score,
        pressure_score=evaluation.pressure_score,
        electrical_score=evaluation.electrical_score,
        status=evaluation.status,
        active_breaches=evaluation.breaches,
        is_simulated=is_sim,
    )
    db.add(health_snapshot)

    prediction = Prediction(
        machine_id=machine.id,
        sensor_reading_id=reading.id,
        model_name=evaluation.model_name,
        model_version=evaluation.model_version,
        failure_prob_7d=evaluation.failure_risk_7d,
        failure_prob_30d=evaluation.failure_risk_30d,
        failure_prob_90d=evaluation.failure_risk_90d,
        estimated_rul_hours=evaluation.rul_hours,
        confidence_pct=92.4,
        primary_failure_mode=evaluation.primary_failure_mode,
        recommended_action=evaluation.recommended_action,
        evaluation_metadata=evaluation.evaluation_metadata,
        is_simulated=is_sim,
    )
    db.add(prediction)

    alerts_created = 0
    for breach_msg in evaluation.breaches:
        metric_name = breach_msg.split(" ")[0]
        severity = "Critical" if evaluation.status == "High Risk" else "High"
        alert = Alert(
            machine_id=machine.id,
            sensor_reading_id=reading.id,
            severity=severity,
            status="Active",
            metric=metric_name,
            measured_value=breach_msg,
            threshold_value="Calibrated limit",
            message=f"{breach_msg} on {machine.machine_code}",
            is_simulated=is_sim,
        )
        db.add(alert)
        alerts_created += 1

    db.commit()
    db.refresh(reading)

    return SensorSubmissionResponse(
        reading=reading,
        updated_health_score=machine.health_score,
        updated_failure_risk_pct=machine.failure_risk_pct,
        updated_status=machine.status,
        generated_alerts_count=alerts_created,
        simulation_notice=(
            "Simulated sensor reading recorded and clearly tagged." if is_sim else None
        ),
    )


@router.get(
    "/machines/{machine_id}/history",
    response_model=SensorHistoryResponse,
    summary="Fetch sensor reading history for a machine with explicit simulation labels",
)
def get_sensor_history(
    machine_id: int,
    limit: int = Query(default=48, ge=1, le=500),
    simulated_only: Optional[bool] = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    machine = db.scalar(select(Machine).where(Machine.id == machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")

    stmt = (
        select(SensorReading)
        .where(SensorReading.machine_id == machine_id)
        .order_by(desc(SensorReading.recorded_at))
        .limit(limit)
    )
    if simulated_only is not None:
        stmt = stmt.where(SensorReading.is_simulated == simulated_only)

    readings = list(db.scalars(stmt).all())
    has_sim = any(r.is_simulated for r in readings)

    return SensorHistoryResponse(
        machine_id=machine.id,
        machine_code=machine.machine_code,
        total_points=len(readings),
        contains_simulated_data=has_sim,
        simulation_notice=(
            "Includes simulated demo telemetry (is_simulated=true)." if has_sim else None
        ),
        readings=readings,
    )
