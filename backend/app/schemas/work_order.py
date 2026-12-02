from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

WorkOrderPriority = Literal["Critical", "High", "Medium", "Low"]
WorkOrderStatus = Literal[
    "Pending Review",
    "Approved",
    "Assigned",
    "In Progress",
    "Completed",
    "Rejected",
]
RelatedSensorType = Literal[
    "Temperature",
    "Vibration",
    "Pressure",
    "RPM",
    "Current",
    "AI Risk",
    "General",
]


class WorkOrderCreateRequest(BaseModel):
    machine_id: int = Field(..., gt=0)
    alert_id: Optional[int] = Field(default=None, gt=0)
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=5, max_length=2000)
    related_sensor: RelatedSensorType = "General"
    recommended_inspection: str = Field(default="", max_length=1000)
    priority: WorkOrderPriority = "High"
    estimated_hours: float = Field(default=4.0, gt=0.0, le=500.0)
    scheduled_inspection: Optional[datetime] = None
    due_date: Optional[datetime] = None


class WorkOrderApprovalRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    approval_notes: str = Field(default="", max_length=1000)


class WorkOrderAssignRequest(BaseModel):
    assigned_to_id: int = Field(..., gt=0)
    scheduled_inspection: Optional[datetime] = None
    notes: str = Field(default="", max_length=500)


class WorkOrderStatusUpdateRequest(BaseModel):
    status: Literal["In Progress", "Completed"]
    notes: str = Field(default="", max_length=500)


class WorkOrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_id: int
    alert_id: Optional[int]
    title: str
    description: str
    related_sensor: str
    recommended_inspection: str
    priority: str
    status: str
    approval_status: str
    requested_by_id: Optional[int]
    approved_by_id: Optional[int]
    assigned_by_id: Optional[int]
    assigned_to_id: Optional[int]
    estimated_hours: float
    scheduled_inspection: Optional[datetime]
    due_date: Optional[datetime]
    approved_at: Optional[datetime]
    assigned_at: Optional[datetime]
    completed_at: Optional[datetime]
    approval_notes: Optional[str]
    created_at: datetime
    updated_at: datetime


class WorkOrderHistoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    work_order_id: int
    actor_id: Optional[int]
    action: str
    previous_status: Optional[str]
    new_status: str
    previous_approval_status: Optional[str]
    new_approval_status: str
    notes: Optional[str]
    created_at: datetime
