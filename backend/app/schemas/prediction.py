from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class PredictionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_id: int
    sensor_reading_id: Optional[int]
    model_name: str
    model_version: str
    failure_prob_7d: float
    failure_prob_30d: float
    failure_prob_90d: float
    estimated_rul_hours: int
    confidence_pct: float
    primary_failure_mode: str
    recommended_action: str
    evaluation_metadata: Dict[str, Any]
    is_simulated: bool
    generated_at: datetime


class FailureRiskItem(BaseModel):
    machine_id: int
    machine_code: str
    machine_name: str
    zone: str
    status: str
    health_score: float
    failure_risk_pct: float
    rul_hours: int
    primary_failure_mode: Optional[str] = None
    model_version: Optional[str] = None


class WhatIfSimulationRequest(BaseModel):
    machine_id: int = Field(..., gt=0)
    load_factor_pct: float = Field(..., ge=50.0, le=150.0)
    ambient_temp_delta_c: float = Field(..., ge=-15.0, le=35.0)
    cooling_efficiency_pct: float = Field(..., ge=40.0, le=100.0)


class WhatIfSimulationResponse(BaseModel):
    machine_id: int
    machine_code: str
    baseline_rul_hours: int
    baseline_risk_30d: float
    projected_rul_hours: int
    projected_risk_30d: float
    projected_status: str
    is_simulated: bool = True
    simulation_notice: str = "Simulated stress-test projection; not persisted to production telemetry."


class MLSensorEvaluateRequest(BaseModel):
    machine_id: Optional[int] = Field(default=None, gt=0)
    temperature_c: float = Field(..., ge=-40.0, le=500.0)
    vibration_mm_s: float = Field(..., ge=0.0, le=100.0)
    pressure_bar: float = Field(..., ge=0.0, le=1000.0)
    rpm: int = Field(..., ge=0, le=50000)
    current_amps: float = Field(..., ge=0.0, le=1000.0)
    zone: str = Field(default="CNC Machining", min_length=2, max_length=80)
    is_simulated: bool = Field(default=False)


class MLSensorEvaluateResponse(BaseModel):
    inference_mode: str
    trained_model_loaded: bool
    model_name: str
    model_version: str
    training_dataset: str
    health_score: float
    component_scores: Dict[str, float]
    status: str
    failure_risk_pct: float
    classifier_failure_prob_pct: Optional[float]
    estimated_rul_hours: int
    is_anomaly: bool
    anomaly_score: float
    active_breaches: List[str]
    primary_failure_mode: str
    recommended_action: str
    is_simulated: bool
    simulation_notice: Optional[str]
    model_limitations: List[str]
    disclaimer: str


class MLModelInfoResponse(BaseModel):
    trained_model_loaded: bool
    inference_mode: str
    model_name: str
    model_version: str
    training_dataset: str
    trained_on_simulated_data: bool
    recorded_evaluation_metrics: Optional[Dict[str, Any]]
    feature_mismatch_notes: Dict[str, Any]
    model_limitations: List[str]
    disclaimer: str
