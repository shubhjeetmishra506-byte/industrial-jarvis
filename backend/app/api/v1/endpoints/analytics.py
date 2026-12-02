from collections import defaultdict
from typing import Dict, List

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.models.entities import Alert, Machine, SensorReading, User, WorkOrder
from app.schemas.analytics import DashboardAnalyticsResponse, ZoneAnalyticsItem

router = APIRouter(prefix="/analytics", tags=["Dashboard Analytics"])


@router.get(
    "/overview",
    response_model=DashboardAnalyticsResponse,
    summary="Compute plant-wide KPIs, zone health summary, and active queue counts",
)
def get_dashboard_analytics(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    machines = list(db.scalars(select(Machine)).all())
    total_machines = len(machines)
    healthy = sum(1 for m in machines if m.status == "Healthy")
    attention = sum(1 for m in machines if m.status == "Attention")
    high_risk = sum(1 for m in machines if m.status == "High Risk")
    avg_health = (
        round(sum(m.health_score for m in machines) / total_machines, 1)
        if total_machines > 0
        else 0.0
    )

    by_zone: Dict[str, List[Machine]] = defaultdict(list)
    for machine in machines:
        by_zone[machine.zone].append(machine)

    zone_items = [
        ZoneAnalyticsItem(
            zone=zone_name,
            machine_count=len(group),
            avg_health_score=round(
                sum(m.health_score for m in group) / len(group), 1
            ),
            high_risk_count=sum(1 for m in group if m.status == "High Risk"),
        )
        for zone_name, group in sorted(by_zone.items())
    ]

    active_alerts = (
        db.scalar(
            select(func.count()).select_from(Alert).where(Alert.status == "Active")
        )
        or 0
    )
    pending_approval = (
        db.scalar(
            select(func.count())
            .select_from(WorkOrder)
            .where(WorkOrder.approval_status == "pending_review")
        )
        or 0
    )
    open_work_orders = (
        db.scalar(
            select(func.count())
            .select_from(WorkOrder)
            .where(WorkOrder.status.in_(["Pending Review", "Approved", "Assigned", "In Progress"]))
        )
        or 0
    )
    simulated_count = (
        db.scalar(
            select(func.count())
            .select_from(SensorReading)
            .where(SensorReading.is_simulated.is_(True))
        )
        or 0
    )

    return DashboardAnalyticsResponse(
        total_machines=total_machines,
        healthy_machines=healthy,
        attention_machines=attention,
        high_risk_machines=high_risk,
        average_health_score=avg_health,
        active_alerts=active_alerts,
        pending_approval_work_orders=pending_approval,
        open_work_orders=open_work_orders,
        zones=zone_items,
        contains_simulated_data=simulated_count > 0,
        simulation_notice=(
            "Analytics include labeled simulated demo sensor readings."
            if simulated_count > 0
            else "All analytics reflect hardware telemetry."
        ),
    )
