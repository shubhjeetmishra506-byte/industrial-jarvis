from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.models.entities import Alert, Machine, User, WorkOrder
from app.services.maintenance_engine import build_safe_csv

router = APIRouter(prefix="/reports", tags=["CSV Reports"])


@router.get(
    "/csv",
    summary="Download formula-safe CSV report for machines, alerts, or work orders",
)
def export_csv_report(
    report_type: Literal["machines", "alerts", "work_orders"] = Query(default="machines"),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    if report_type == "machines":
        rows = db.scalars(select(Machine).order_by(Machine.id)).all()
        csv_text = build_safe_csv(
            [
                "ID",
                "Machine Code",
                "Name",
                "Zone",
                "Line",
                "Status",
                "Health Score (%)",
                "30d Failure Risk (%)",
                "Est. RUL (h)",
            ],
            [
                [
                    m.id,
                    m.machine_code,
                    m.name,
                    m.zone,
                    m.production_line,
                    m.status,
                    m.health_score,
                    m.failure_risk_pct,
                    m.rul_hours,
                ]
                for m in rows
            ],
        )
    elif report_type == "alerts":
        rows = db.scalars(select(Alert).order_by(desc(Alert.created_at))).all()
        csv_text = build_safe_csv(
            [
                "Alert ID",
                "Machine ID",
                "Severity",
                "Status",
                "Metric",
                "Measured Value",
                "Is Simulated",
                "Created At",
            ],
            [
                [
                    a.id,
                    a.machine_id,
                    a.severity,
                    a.status,
                    a.metric,
                    a.measured_value,
                    a.is_simulated,
                    a.created_at.isoformat(),
                ]
                for a in rows
            ],
        )
    else:
        rows = db.scalars(select(WorkOrder).order_by(desc(WorkOrder.created_at))).all()
        csv_text = build_safe_csv(
            [
                "Work Order ID",
                "Machine ID",
                "Title",
                "Priority",
                "Status",
                "Approval Status",
                "Approved By ID",
                "Assigned To ID",
                "Estimated Hours",
            ],
            [
                [
                    w.id,
                    w.machine_id,
                    w.title,
                    w.priority,
                    w.status,
                    w.approval_status,
                    w.approved_by_id or "",
                    w.assigned_to_id or "",
                    w.estimated_hours,
                ]
                for w in rows
            ],
        )

    filename = f"industrial-jarvis-{report_type}-report.csv"
    return StreamingResponse(
        iter([csv_text]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
