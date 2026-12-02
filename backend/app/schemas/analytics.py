from typing import List
from pydantic import BaseModel


class ZoneAnalyticsItem(BaseModel):
    zone: str
    machine_count: int
    avg_health_score: float
    high_risk_count: int


class DashboardAnalyticsResponse(BaseModel):
    total_machines: int
    healthy_machines: int
    attention_machines: int
    high_risk_machines: int
    average_health_score: float
    active_alerts: int
    pending_approval_work_orders: int
    open_work_orders: int
    zones: List[ZoneAnalyticsItem]
    contains_simulated_data: bool
    simulation_notice: str
