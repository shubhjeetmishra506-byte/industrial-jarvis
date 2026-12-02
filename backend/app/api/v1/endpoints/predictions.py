from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_roles
from app.models.entities import Machine, Prediction, SensorReading, User
from app.schemas.prediction import (
    FailureRiskItem,
    MLModelInfoResponse,
    MLSensorEvaluateRequest,
    MLSensorEvaluateResponse,
    PredictionResponse,
    WhatIfSimulationRequest,
    WhatIfSimulationResponse,
)
from app.services.maintenance_engine import (
    evaluate_telemetry_health,
    simulate_what_if_stress,
)
from ml.inference import get_model_status_metadata, run_ml_prediction

router = APIRouter(prefix="/predictions", tags=["AI Predictions & Failure Risk"])


@router.get("", response_model=List[PredictionResponse], summary="List latest AI prediction results")
def list_predictions(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    stmt = select(Prediction).order_by(desc(Prediction.generated_at)).limit(limit)
    return list(db.scalars(stmt).all())


@router.get(
    "/model-info",
    response_model=MLModelInfoResponse,
    summary="Inspect active ML model bundle, recorded evaluation metrics, C-MAPSS feature mismatches, and limitations",
)
def get_ml_model_info(_user: User = Depends(get_current_user)):
    return MLModelInfoResponse(**get_model_status_metadata())


@router.post(
    "/ml-evaluate",
    response_model=MLSensorEvaluateResponse,
    summary="Evaluate 5 factory sensor readings using trained ML models (or calibrated fallback) with explicit limitations",
)
def evaluate_with_ml_pipeline(
    payload: MLSensorEvaluateRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    zone = payload.zone
    history_window = None

    if payload.machine_id is not None:
        machine = db.scalar(select(Machine).where(Machine.id == payload.machine_id))
        if not machine:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")
        zone = machine.zone
        recent_rows = list(
            db.scalars(
                select(SensorReading)
                .where(SensorReading.machine_id == machine.id)
                .order_by(desc(SensorReading.recorded_at))
                .limit(4)
            ).all()
        )
        history_window = [
            {
                "unit_id": "API-EVAL",
                "cycle": idx + 1,
                "temperature_c": r.temperature_c,
                "vibration_mm_s": r.vibration_mm_s,
                "pressure_bar": r.pressure_bar,
                "rpm": r.rpm,
                "current_amps": r.current_amps,
            }
            for idx, r in enumerate(reversed(recent_rows))
        ]

    result = run_ml_prediction(
        temperature_c=payload.temperature_c,
        vibration_mm_s=payload.vibration_mm_s,
        pressure_bar=payload.pressure_bar,
        rpm=payload.rpm,
        current_amps=payload.current_amps,
        zone=zone,
        is_simulated=payload.is_simulated,
        history_window=history_window,
    )
    return MLSensorEvaluateResponse(**result)


@router.get(
    "/failure-risk",
    response_model=List[FailureRiskItem],
    summary="Get ranked fleet failure-risk and remaining useful life (RUL) overview",
)
def get_failure_risk_overview(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    machines = list(
        db.scalars(select(Machine).order_by(desc(Machine.failure_risk_pct))).all()
    )
    items: List[FailureRiskItem] = []
    for machine in machines:
        latest_pred = db.scalar(
            select(Prediction)
            .where(Prediction.machine_id == machine.id)
            .order_by(desc(Prediction.generated_at))
        )
        items.append(
            FailureRiskItem(
                machine_id=machine.id,
                machine_code=machine.machine_code,
                machine_name=machine.name,
                zone=machine.zone,
                status=machine.status,
                health_score=machine.health_score,
                failure_risk_pct=machine.failure_risk_pct,
                rul_hours=machine.rul_hours,
                primary_failure_mode=latest_pred.primary_failure_mode if latest_pred else None,
                model_version=latest_pred.model_version if latest_pred else None,
            )
        )
    return items


@router.post(
    "/machines/{machine_id}/generate",
    response_model=PredictionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Run predictive model evaluation from latest machine telemetry",
)
def generate_prediction_for_machine(
    machine_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "supervisor", "engineer")),
):
    machine = db.scalar(select(Machine).where(Machine.id == machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")

    latest_reading = db.scalar(
        select(SensorReading)
        .where(SensorReading.machine_id == machine_id)
        .order_by(desc(SensorReading.recorded_at))
    )
    if not latest_reading:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot generate prediction: no sensor readings exist for this machine.",
        )

    evaluation = evaluate_telemetry_health(
        temperature_c=latest_reading.temperature_c,
        vibration_mm_s=latest_reading.vibration_mm_s,
        pressure_bar=latest_reading.pressure_bar,
        rpm=latest_reading.rpm,
        current_amps=latest_reading.current_amps,
        zone=machine.zone,
    )

    prediction = Prediction(
        machine_id=machine.id,
        sensor_reading_id=latest_reading.id,
        model_name=evaluation.model_name,
        model_version=evaluation.model_version,
        failure_prob_7d=evaluation.failure_risk_7d,
        failure_prob_30d=evaluation.failure_risk_30d,
        failure_prob_90d=evaluation.failure_risk_90d,
        estimated_rul_hours=evaluation.rul_hours,
        confidence_pct=93.1,
        primary_failure_mode=evaluation.primary_failure_mode,
        recommended_action=evaluation.recommended_action,
        evaluation_metadata=evaluation.evaluation_metadata,
        is_simulated=latest_reading.is_simulated,
    )
    db.add(prediction)
    db.commit()
    db.refresh(prediction)
    return prediction


@router.post(
    "/simulate",
    response_model=WhatIfSimulationResponse,
    summary="Run non-persistent What-If operating stress simulation",
)
def simulate_machine_stress(
    payload: WhatIfSimulationRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    machine = db.scalar(select(Machine).where(Machine.id == payload.machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")

    proj_rul, proj_risk, proj_status = simulate_what_if_stress(
        base_rul_hours=machine.rul_hours,
        base_risk_30d=machine.failure_risk_pct,
        load_factor_pct=payload.load_factor_pct,
        ambient_temp_delta_c=payload.ambient_temp_delta_c,
        cooling_efficiency_pct=payload.cooling_efficiency_pct,
    )
    return WhatIfSimulationResponse(
        machine_id=machine.id,
        machine_code=machine.machine_code,
        baseline_rul_hours=machine.rul_hours,
        baseline_risk_30d=machine.failure_risk_pct,
        projected_rul_hours=proj_rul,
        projected_risk_30d=proj_risk,
        projected_status=proj_status,
    )
