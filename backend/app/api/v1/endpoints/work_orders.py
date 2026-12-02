from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_roles
from app.models.entities import Alert, Machine, User, WorkOrder, WorkOrderHistory
from app.schemas.work_order import (
    WorkOrderApprovalRequest,
    WorkOrderAssignRequest,
    WorkOrderCreateRequest,
    WorkOrderHistoryResponse,
    WorkOrderResponse,
    WorkOrderStatusUpdateRequest,
)
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/work-orders", tags=["Maintenance Work Orders"])


@router.get("", response_model=List[WorkOrderResponse], summary="List maintenance work orders")
def list_work_orders(
    wo_status: Optional[str] = Query(default=None, alias="status"),
    approval_status: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    related_sensor: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    stmt = select(WorkOrder).order_by(desc(WorkOrder.created_at))
    if wo_status:
        stmt = stmt.where(WorkOrder.status == wo_status)
    if approval_status:
        stmt = stmt.where(WorkOrder.approval_status == approval_status)
    if priority:
        stmt = stmt.where(WorkOrder.priority == priority)
    if related_sensor:
        stmt = stmt.where(WorkOrder.related_sensor == related_sensor)
    stmt = stmt.offset(offset).limit(limit)
    return list(db.scalars(stmt).all())


@router.post(
    "",
    response_model=WorkOrderResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a maintenance work order (starts in Pending Review until authorized human approval)",
)
def create_work_order(
    payload: WorkOrderCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "supervisor", "engineer", "operator")),
):
    machine = db.scalar(select(Machine).where(Machine.id == payload.machine_id))
    if not machine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Machine not found.")

    linked_alert = None
    if payload.alert_id is not None:
        linked_alert = db.scalar(select(Alert).where(Alert.id == payload.alert_id))
        if not linked_alert:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked alert not found.")
        if linked_alert.machine_id != machine.id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Linked alert does not belong to the specified machine.",
            )

    inferred_sensor = (
        payload.related_sensor
        if payload.related_sensor != "General"
        else (linked_alert.metric if linked_alert else "General")
    )

    # Safety Policy: Work orders start in Pending Review; never auto-approve or initiate physical maintenance.
    work_order = WorkOrder(
        machine_id=machine.id,
        alert_id=payload.alert_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        related_sensor=inferred_sensor,
        recommended_inspection=payload.recommended_inspection.strip()
        or f"Perform LOTO isolation and inspect {inferred_sensor} subsystem.",
        priority=payload.priority,
        status="Pending Review",
        approval_status="pending_review",
        requested_by_id=current_user.id,
        estimated_hours=payload.estimated_hours,
        scheduled_inspection=payload.scheduled_inspection or payload.due_date,
        due_date=payload.due_date or payload.scheduled_inspection,
    )
    db.add(work_order)
    db.flush()

    db.add(
        WorkOrderHistory(
            work_order_id=work_order.id,
            actor_id=current_user.id,
            action="created",
            previous_status=None,
            new_status=work_order.status,
            previous_approval_status=None,
            new_approval_status=work_order.approval_status,
            notes="Work order drafted; awaiting authorized human approval before assignment.",
        )
    )
    record_audit_event(
        db,
        action="work_order.created",
        resource_type="maintenance_work_orders",
        resource_id=str(work_order.id),
        actor_id=current_user.id,
        actor_role=current_user.role,
        details={
            "machine_id": machine.id,
            "priority": payload.priority,
            "related_sensor": inferred_sensor,
            "alert_id": payload.alert_id,
        },
    )

    db.commit()
    db.refresh(work_order)
    return work_order


@router.post(
    "/{work_order_id}/approve",
    response_model=WorkOrderResponse,
    summary="Authorized human approval/rejection (Pending Review -> Approved or Rejected, Supervisor/Admin only)",
)
def approve_or_reject_work_order(
    work_order_id: int,
    payload: WorkOrderApprovalRequest,
    db: Session = Depends(get_db),
    approver: User = Depends(require_roles("admin", "supervisor")),
):
    work_order = db.scalar(select(WorkOrder).where(WorkOrder.id == work_order_id))
    if not work_order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work order not found.")
    if work_order.status != "Pending Review":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only work orders in 'Pending Review' can be approved or rejected (current: '{work_order.status}').",
        )

    prev_status = work_order.status
    prev_approval = work_order.approval_status

    if payload.decision == "approved":
        work_order.approval_status = "approved"
        work_order.status = "Approved"
        history_action = "approved"
    else:
        work_order.approval_status = "rejected"
        work_order.status = "Rejected"
        history_action = "rejected"

    work_order.approved_by_id = approver.id
    work_order.approved_at = datetime.now(timezone.utc)
    work_order.approval_notes = payload.approval_notes.strip()

    db.add(
        WorkOrderHistory(
            work_order_id=work_order.id,
            actor_id=approver.id,
            action=history_action,
            previous_status=prev_status,
            new_status=work_order.status,
            previous_approval_status=prev_approval,
            new_approval_status=work_order.approval_status,
            notes=work_order.approval_notes or f"Decision: {payload.decision}",
        )
    )
    record_audit_event(
        db,
        action=f"work_order.{history_action}",
        resource_type="maintenance_work_orders",
        resource_id=str(work_order.id),
        actor_id=approver.id,
        actor_role=approver.role,
        details={"new_status": work_order.status},
    )

    db.commit()
    db.refresh(work_order)
    return work_order


@router.post(
    "/{work_order_id}/assign",
    response_model=WorkOrderResponse,
    summary="Assign qualified technician to an approved work order (Approved -> Assigned, Supervisor/Admin only)",
)
def assign_work_order(
    work_order_id: int,
    payload: WorkOrderAssignRequest,
    db: Session = Depends(get_db),
    assigner: User = Depends(require_roles("admin", "supervisor")),
):
    work_order = db.scalar(select(WorkOrder).where(WorkOrder.id == work_order_id))
    if not work_order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work order not found.")
    if work_order.status != "Approved" or work_order.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Work order must be in 'Approved' state before technician assignment.",
        )

    assignee = db.scalar(select(User).where(User.id == payload.assigned_to_id))
    if not assignee or not assignee.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assigned technician not found or inactive.",
        )
    if assignee.role == "viewer":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Read-only viewer accounts cannot be assigned maintenance work orders.",
        )

    prev_status = work_order.status
    now = datetime.now(timezone.utc)
    work_order.assigned_to_id = assignee.id
    work_order.assigned_by_id = assigner.id
    work_order.assigned_at = now
    if payload.scheduled_inspection is not None:
        work_order.scheduled_inspection = payload.scheduled_inspection
        work_order.due_date = payload.scheduled_inspection
    work_order.status = "Assigned"

    db.add(
        WorkOrderHistory(
            work_order_id=work_order.id,
            actor_id=assigner.id,
            action="assigned",
            previous_status=prev_status,
            new_status="Assigned",
            previous_approval_status=work_order.approval_status,
            new_approval_status=work_order.approval_status,
            notes=payload.notes.strip() or f"Assigned to {assignee.full_name}.",
        )
    )
    record_audit_event(
        db,
        action="work_order.assigned",
        resource_type="maintenance_work_orders",
        resource_id=str(work_order.id),
        actor_id=assigner.id,
        actor_role=assigner.role,
        details={"assigned_to_id": assignee.id, "new_status": "Assigned"},
    )

    db.commit()
    db.refresh(work_order)
    return work_order


@router.patch(
    "/{work_order_id}/status",
    response_model=WorkOrderResponse,
    summary="Advance execution workflow strictly (Assigned -> In Progress -> Completed)",
)
def update_work_order_status(
    work_order_id: int,
    payload: WorkOrderStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "supervisor", "engineer", "operator")),
):
    work_order = db.scalar(select(WorkOrder).where(WorkOrder.id == work_order_id))
    if not work_order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work order not found.")

    if work_order.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Work order requires authorized human approval before execution.",
        )

    allowed_next = {
        "Assigned": "In Progress",
        "In Progress": "Completed",
    }
    expected_next = allowed_next.get(work_order.status)
    if expected_next != payload.status:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid workflow transition: cannot move from '{work_order.status}' to '{payload.status}'.",
        )

    prev_status = work_order.status
    work_order.status = payload.status
    action_name = "started" if payload.status == "In Progress" else "completed"

    if payload.status == "Completed":
        now = datetime.now(timezone.utc)
        work_order.completed_at = now
        machine = db.scalar(select(Machine).where(Machine.id == work_order.machine_id))
        if machine:
            machine.last_maintenance_at = now

    db.add(
        WorkOrderHistory(
            work_order_id=work_order.id,
            actor_id=current_user.id,
            action=action_name,
            previous_status=prev_status,
            new_status=work_order.status,
            previous_approval_status=work_order.approval_status,
            new_approval_status=work_order.approval_status,
            notes=payload.notes.strip() or f"Status transitioned from {prev_status} to {payload.status}",
        )
    )
    record_audit_event(
        db,
        action=f"work_order.{action_name}",
        resource_type="maintenance_work_orders",
        resource_id=str(work_order.id),
        actor_id=current_user.id,
        actor_role=current_user.role,
        details={"previous_status": prev_status, "new_status": work_order.status},
    )

    db.commit()
    db.refresh(work_order)
    return work_order


@router.get(
    "/{work_order_id}/history",
    response_model=List[WorkOrderHistoryResponse],
    summary="Get full approval and status transition history for a maintenance work order",
)
def get_work_order_history(
    work_order_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    work_order = db.scalar(select(WorkOrder).where(WorkOrder.id == work_order_id))
    if not work_order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work order not found.")

    return list(
        db.scalars(
            select(WorkOrderHistory)
            .where(WorkOrderHistory.work_order_id == work_order_id)
            .order_by(desc(WorkOrderHistory.created_at))
        ).all()
    )
