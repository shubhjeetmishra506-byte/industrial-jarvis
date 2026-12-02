from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_roles
from app.models.entities import (
    Factory,
    Machine,
    MachineHealthScore,
    SensorReading,
    User,
)
from app.schemas.machine import (
    MachineHealthResponse,
    MachineHealthScoreSnapshot,
    MachineRegisterRequest,
    MachineResponse,
    MachineUpdateRequest,
)
from app.services.maintenance_engine import evaluate_telemetry_health

router = APIRouter(prefix="/machines", tags=["Machines & Health"])


@router.get("", response_model=List[MachineResponse], summary="List and filter machines")
def list_machines(
    search: Optional[str] = Query(default=None, max_length=100),
    zone: Optional[str] = Query(default=None, max_length=80),
    machine_status: Optional[str] = Query(default=None, alias="status"),
    factory_id: Optional[int] = Query(default=None, gt=0),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    stmt = select(Machine).order_by(Machine.id)
    if factory_id is not None:
        stmt = stmt.where(Machine.factory_id == factory_id)
    if zone:
        stmt = stmt.where(Machine.zone == zone)
    if machine_status:
        stmt = stmt.where(Machine.status == machine_status)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Machine.machine_code.ilike(pattern),
                Machine.name.ilike(pattern),
                Machine.production_line.ilike(pattern),
            )
        )
    stmt = stmt.offset(offset).limit(limit)
    return list(db.scalars(stmt).all())


@router.post(
    "",
    response_model=MachineResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new machine asset (Admin/Supervisor/Engineer)",
)
def register_machine(
    payload: MachineRegisterRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "supervisor", "engineer")),
):
    factory = db.scalar(select(Factory).where(Factory.id == payload.factory_id))
    if not factory:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target factory does not exist.",
        )

    existing = db.scalar(
        select(Machine).where(Machine.machine_code == payload.machine_code.upper())
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Machine code is already registered.",
        )

    machine = Machine(
        machine_code=payload.machine_code.upper(),
        name=payload.name.strip(),
        machine_type=payload.machine_type.strip(),
        zone=payload.zone.strip(),
        production_line=payload.production_line.strip(),
        factory_id=payload.factory_id,
    )
    db.add(machine)
    db.commit()
    db.refresh(machine)
    return machine


@router.get("/{machine_id}", response_model=MachineResponse, summary="Get machine details and status")
def get_machine(
    machine_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    machine = db.scalar(select(Machine).where(Machine.id == machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")
    return machine


@router.patch("/{machine_id}", response_model=MachineResponse, summary="Update machine details or status")
def update_machine(
    machine_id: int,
    payload: MachineUpdateRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "supervisor", "engineer")),
):
    machine = db.scalar(select(Machine).where(Machine.id == machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")

    if payload.name is not None:
        machine.name = payload.name.strip()
    if payload.zone is not None:
        machine.zone = payload.zone.strip()
    if payload.production_line is not None:
        machine.production_line = payload.production_line.strip()
    if payload.status is not None:
        machine.status = payload.status

    db.commit()
    db.refresh(machine)
    return machine


@router.get(
    "/{machine_id}/health",
    response_model=MachineHealthResponse,
    summary="Get machine health score, component breakdowns, and active sensor breaches",
)
def get_machine_health(
    machine_id: int,
    history_limit: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    machine = db.scalar(select(Machine).where(Machine.id == machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")

    snapshots = list(
        db.scalars(
            select(MachineHealthScore)
            .where(MachineHealthScore.machine_id == machine_id)
            .order_by(desc(MachineHealthScore.evaluated_at))
            .limit(history_limit)
        ).all()
    )

    breaches: List[str] = []
    based_on_simulated = False
    if snapshots:
        breaches = list(snapshots[0].active_breaches or [])
        based_on_simulated = snapshots[0].is_simulated
    else:
        latest_reading = db.scalar(
            select(SensorReading)
            .where(SensorReading.machine_id == machine_id)
            .order_by(desc(SensorReading.recorded_at))
        )
        if latest_reading:
            based_on_simulated = latest_reading.is_simulated
            evaluation = evaluate_telemetry_health(
                temperature_c=latest_reading.temperature_c,
                vibration_mm_s=latest_reading.vibration_mm_s,
                pressure_bar=latest_reading.pressure_bar,
                rpm=latest_reading.rpm,
                current_amps=latest_reading.current_amps,
                zone=machine.zone,
            )
            breaches = evaluation.breaches

    return MachineHealthResponse(
        machine_id=machine.id,
        machine_code=machine.machine_code,
        name=machine.name,
        status=machine.status,
        health_score=machine.health_score,
        failure_risk_pct=machine.failure_risk_pct,
        rul_hours=machine.rul_hours,
        active_breaches=breaches,
        based_on_simulated_data=based_on_simulated,
        recent_snapshots=[
            MachineHealthScoreSnapshot.model_validate(s) for s in snapshots
        ],
    )
