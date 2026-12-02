from datetime import datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

MachineStatus = Literal["Healthy", "Attention", "High Risk"]


class MachineRegisterRequest(BaseModel):
    machine_code: str = Field(..., min_length=2, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(..., min_length=2, max_length=150)
    machine_type: str = Field(..., min_length=2, max_length=100)
    zone: str = Field(..., min_length=2, max_length=80)
    production_line: str = Field(..., min_length=1, max_length=64)
    factory_id: int = Field(..., gt=0)


class MachineUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    zone: Optional[str] = Field(default=None, min_length=2, max_length=80)
    production_line: Optional[str] = Field(default=None, min_length=1, max_length=64)
    status: Optional[MachineStatus] = None


class MachineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_code: str
    name: str
    machine_type: str
    zone: str
    production_line: str
    status: str
    health_score: float
    failure_risk_pct: float
    rul_hours: int
    factory_id: int
    last_maintenance_at: Optional[datetime]
    created_at: datetime


class MachineHealthScoreSnapshot(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_id: int
    sensor_reading_id: Optional[int]
    health_score: float
    thermal_score: float
    vibration_score: float
    pressure_score: float
    electrical_score: float
    status: str
    active_breaches: List[str]
    is_simulated: bool
    evaluated_at: datetime


class MachineHealthResponse(BaseModel):
    machine_id: int
    machine_code: str
    name: str
    status: str
    health_score: float
    failure_risk_pct: float
    rul_hours: int
    active_breaches: List[str]
    based_on_simulated_data: bool
    recent_snapshots: List[MachineHealthScoreSnapshot] = []
