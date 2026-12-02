from datetime import datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

DataSourceType = Literal["hardware_telemetry", "simulated"]


class SensorReadingCreateRequest(BaseModel):
    machine_id: int = Field(..., gt=0)
    temperature_c: float = Field(..., ge=-40.0, le=500.0)
    vibration_mm_s: float = Field(..., ge=0.0, le=100.0)
    pressure_bar: float = Field(..., ge=0.0, le=1000.0)
    rpm: int = Field(..., ge=0, le=50000)
    current_amps: float = Field(..., ge=0.0, le=1000.0)
    is_simulated: bool = Field(
        default=False,
        description="Explicit flag marking whether telemetry originated from a simulator.",
    )
    data_source: DataSourceType = Field(default="hardware_telemetry")


class SensorReadingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_id: int
    temperature_c: float
    vibration_mm_s: float
    pressure_bar: float
    rpm: int
    current_amps: float
    is_simulated: bool
    data_source: str
    recorded_at: datetime


class SensorSubmissionResponse(BaseModel):
    reading: SensorReadingResponse
    updated_health_score: float
    updated_failure_risk_pct: float
    updated_status: str
    generated_alerts_count: int
    simulation_notice: Optional[str] = None


class SensorHistoryResponse(BaseModel):
    machine_id: int
    machine_code: str
    total_points: int
    contains_simulated_data: bool
    simulation_notice: Optional[str] = None
    readings: List[SensorReadingResponse]
