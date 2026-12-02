from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_roles
from app.models.entities import Alert, Machine, User
from app.schemas.alert import AlertCreateRequest, AlertResponse
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/alerts", tags=["Alerts & History"])


@router.get("", response_model=List[AlertResponse], summary="List alert history with filters")
def list_alerts(
    severity: Optional[str] = Query(default=None),
    alert_status: Optional[str] = Query(default=None, alias="status"),
    metric: Optional[str] = Query(default=None),
    machine_id: Optional[int] = Query(default=None, gt=0),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    stmt = select(Alert).order_by(desc(Alert.created_at))
    if severity:
        stmt = stmt.where(Alert.severity == severity)
    if alert_status:
        stmt = stmt.where(Alert.status == alert_status)
    if metric:
        stmt = stmt.where(Alert.metric == metric)
    if machine_id is not None:
        stmt = stmt.where(Alert.machine_id == machine_id)
    stmt = stmt.offset(offset).limit(limit)
    return list(db.scalars(stmt).all())


@router.post(
    "",
    response_model=AlertResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a manual, threshold-triggered, or AI risk alert",
)
def create_alert(
    payload: AlertCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "supervisor", "engineer", "operator")),
):
    machine = db.scalar(select(Machine).where(Machine.id == payload.machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")

    alert = Alert(
        machine_id=machine.id,
        severity=payload.severity,
        status="Active",
        metric=payload.metric.strip(),
        measured_value=payload.measured_value.strip(),
        threshold_value=payload.threshold_value.strip(),
        message=payload.message.strip(),
        is_simulated=payload.is_simulated,
    )
    db.add(alert)
    db.flush()

    record_audit_event(
        db,
        action="alert.created",
        resource_type="alerts",
        resource_id=str(alert.id),
        actor_id=current_user.id,
        actor_role=current_user.role,
        details={
            "machine_id": machine.id,
            "severity": alert.severity,
            "metric": alert.metric,
            "is_simulated": alert.is_simulated,
        },
    )

    db.commit()
    db.refresh(alert)
    return alert


@router.patch(
    "/{alert_id}/review",
    response_model=AlertResponse,
    summary="Mark an active alert as reviewed with human reviewer timestamp",
)
def mark_alert_reviewed(
    alert_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "supervisor", "engineer", "operator")),
):
    alert = db.scalar(select(Alert).where(Alert.id == alert_id))
    if not alert:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found.")
    if alert.status == "Resolved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Resolved alerts cannot be marked back to Reviewed.",
        )

    alert.status = "Reviewed"
    alert.reviewed_by_id = current_user.id
    alert.reviewed_at = datetime.now(timezone.utc)

    record_audit_event(
        db,
        action="alert.reviewed",
        resource_type="alerts",
        resource_id=str(alert.id),
        actor_id=current_user.id,
        actor_role=current_user.role,
        details={"machine_id": alert.machine_id, "severity": alert.severity, "metric": alert.metric},
    )

    db.commit()
    db.refresh(alert)
    return alert


@router.patch(
    "/{alert_id}/resolve",
    response_model=AlertResponse,
    summary="Mark an alert as resolved",
)
def resolve_alert(
    alert_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "supervisor", "engineer")),
):
    alert = db.scalar(select(Alert).where(Alert.id == alert_id))
    if not alert:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found.")

    now = datetime.now(timezone.utc)
    alert.status = "Resolved"
    if not alert.reviewed_by_id:
        alert.reviewed_by_id = current_user.id
        alert.reviewed_at = now
    alert.resolved_at = now

    record_audit_event(
        db,
        action="alert.resolved",
        resource_type="alerts",
        resource_id=str(alert.id),
        actor_id=current_user.id,
        actor_role=current_user.role,
        details={"machine_id": alert.machine_id, "severity": alert.severity, "metric": alert.metric},
    )

    db.commit()
    db.refresh(alert)
    return alert
