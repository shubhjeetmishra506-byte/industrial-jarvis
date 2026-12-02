from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

AlertSeverity = Literal["Low", "Medium", "High", "Critical"]
AlertStatus = Literal["Active", "Reviewed", "Resolved"]
AlertMetric = Literal["Temperature", "Vibration", "Pressure", "RPM", "Current", "AI Risk"]


class AlertCreateRequest(BaseModel):
    machine_id: int = Field(..., gt=0)
    severity: AlertSeverity
    metric: AlertMetric
    measured_value: str = Field(..., min_length=1, max_length=64)
    threshold_value: str = Field(..., min_length=1, max_length=64)
    message: str = Field(..., min_length=4, max_length=500)
    is_simulated: bool = False


class AlertResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_id: int
    severity: str
    status: str
    metric: str
    measured_value: str
    threshold_value: str
    message: str
    is_simulated: bool
    reviewed_by_id: Optional[int]
    reviewed_at: Optional[datetime]
    resolved_at: Optional[datetime]
    created_at: datetime
