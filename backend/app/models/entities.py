from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    desc,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


JSONType = JSON().with_variant(JSONB(), "postgresql")


class User(Base):
    """Minimal operational user identity (no unnecessary personal PII)."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "role IN ('admin', 'supervisor', 'engineer', 'operator', 'viewer')",
            name="chk_users_role",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="viewer", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    managed_factories: Mapped[List["Factory"]] = relationship(
        "Factory", back_populates="manager"
    )
    requested_work_orders: Mapped[List["WorkOrder"]] = relationship(
        "WorkOrder", foreign_keys="WorkOrder.requested_by_id", back_populates="requested_by"
    )
    approved_work_orders: Mapped[List["WorkOrder"]] = relationship(
        "WorkOrder", foreign_keys="WorkOrder.approved_by_id", back_populates="approved_by"
    )
    assigned_work_orders: Mapped[List["WorkOrder"]] = relationship(
        "WorkOrder", foreign_keys="WorkOrder.assigned_to_id", back_populates="assigned_to"
    )
    work_order_events: Mapped[List["WorkOrderHistory"]] = relationship(
        "WorkOrderHistory", back_populates="actor"
    )
    assistant_conversations: Mapped[List["AssistantConversation"]] = relationship(
        "AssistantConversation", back_populates="user"
    )
    audit_logs: Mapped[List["AuditLog"]] = relationship("AuditLog", back_populates="actor")


class Factory(Base):
    __tablename__ = "factories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    location: Mapped[str] = mapped_column(String(150), nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    manager_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    manager: Mapped[Optional["User"]] = relationship(
        "User", back_populates="managed_factories"
    )
    machines: Mapped[List["Machine"]] = relationship(
        "Machine", back_populates="factory", cascade="all, delete-orphan"
    )


class Machine(Base):
    __tablename__ = "machines"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Healthy', 'Attention', 'High Risk')",
            name="chk_machines_status",
        ),
        CheckConstraint(
            "health_score >= 0.0 AND health_score <= 100.0",
            name="chk_machines_health_range",
        ),
        CheckConstraint(
            "failure_risk_pct >= 0.0 AND failure_risk_pct <= 100.0",
            name="chk_machines_risk_range",
        ),
        CheckConstraint("rul_hours >= 0", name="chk_machines_rul_non_negative"),
        Index("ix_machines_factory_status", "factory_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    machine_code: Mapped[str] = mapped_column(
        String(40), unique=True, index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    machine_type: Mapped[str] = mapped_column(String(100), nullable=False)
    zone: Mapped[str] = mapped_column(String(80), nullable=False)
    production_line: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="Healthy", nullable=False)
    health_score: Mapped[float] = mapped_column(Float, default=100.0, nullable=False)
    failure_risk_pct: Mapped[float] = mapped_column(Float, default=5.0, nullable=False)
    rul_hours: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    factory_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("factories.id", ondelete="CASCADE"), index=True, nullable=False
    )
    last_maintenance_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    factory: Mapped["Factory"] = relationship("Factory", back_populates="machines")
    sensor_readings: Mapped[List["SensorReading"]] = relationship(
        "SensorReading", back_populates="machine", cascade="all, delete-orphan"
    )
    health_scores: Mapped[List["MachineHealthScore"]] = relationship(
        "MachineHealthScore", back_populates="machine", cascade="all, delete-orphan"
    )
    predictions: Mapped[List["Prediction"]] = relationship(
        "Prediction", back_populates="machine", cascade="all, delete-orphan"
    )
    alerts: Mapped[List["Alert"]] = relationship(
        "Alert", back_populates="machine", cascade="all, delete-orphan"
    )
    work_orders: Mapped[List["WorkOrder"]] = relationship(
        "WorkOrder", back_populates="machine", cascade="all, delete-orphan"
    )
    assistant_conversations: Mapped[List["AssistantConversation"]] = relationship(
        "AssistantConversation", back_populates="machine"
    )


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (
        CheckConstraint(
            "temperature_c >= -40.0 AND temperature_c <= 500.0",
            name="chk_sensor_temp_range",
        ),
        CheckConstraint(
            "vibration_mm_s >= 0.0 AND vibration_mm_s <= 100.0",
            name="chk_sensor_vib_range",
        ),
        CheckConstraint(
            "pressure_bar >= 0.0 AND pressure_bar <= 1000.0",
            name="chk_sensor_press_range",
        ),
        CheckConstraint("rpm >= 0 AND rpm <= 50000", name="chk_sensor_rpm_range"),
        CheckConstraint(
            "current_amps >= 0.0 AND current_amps <= 1000.0",
            name="chk_sensor_current_range",
        ),
        CheckConstraint(
            "data_source IN ('hardware_telemetry', 'simulated')",
            name="chk_sensor_data_source",
        ),
        Index(
            "ix_sensor_readings_machine_recorded_desc",
            "machine_id",
            desc("recorded_at"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    machine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("machines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    temperature_c: Mapped[float] = mapped_column(Float, nullable=False)
    vibration_mm_s: Mapped[float] = mapped_column(Float, nullable=False)
    pressure_bar: Mapped[float] = mapped_column(Float, nullable=False)
    rpm: Mapped[int] = mapped_column(Integer, nullable=False)
    current_amps: Mapped[float] = mapped_column(Float, nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    data_source: Mapped[str] = mapped_column(
        String(40), default="hardware_telemetry", nullable=False
    )
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, index=True, nullable=False
    )

    machine: Mapped["Machine"] = relationship("Machine", back_populates="sensor_readings")
    health_score_snapshot: Mapped[Optional["MachineHealthScore"]] = relationship(
        "MachineHealthScore", back_populates="sensor_reading", uselist=False
    )
    predictions: Mapped[List["Prediction"]] = relationship(
        "Prediction", back_populates="sensor_reading"
    )
    alerts: Mapped[List["Alert"]] = relationship(
        "Alert", back_populates="sensor_reading"
    )


class MachineHealthScore(Base):
    __tablename__ = "machine_health_scores"
    __table_args__ = (
        CheckConstraint(
            "health_score >= 0.0 AND health_score <= 100.0",
            name="chk_mhs_health_score",
        ),
        CheckConstraint(
            "thermal_score >= 0.0 AND thermal_score <= 100.0",
            name="chk_mhs_thermal_score",
        ),
        CheckConstraint(
            "vibration_score >= 0.0 AND vibration_score <= 100.0",
            name="chk_mhs_vibration_score",
        ),
        CheckConstraint(
            "pressure_score >= 0.0 AND pressure_score <= 100.0",
            name="chk_mhs_pressure_score",
        ),
        CheckConstraint(
            "electrical_score >= 0.0 AND electrical_score <= 100.0",
            name="chk_mhs_electrical_score",
        ),
        CheckConstraint(
            "status IN ('Healthy', 'Attention', 'High Risk')",
            name="chk_mhs_status",
        ),
        Index(
            "ix_machine_health_scores_machine_eval_desc",
            "machine_id",
            desc("evaluated_at"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    machine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("machines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    sensor_reading_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True
    )
    health_score: Mapped[float] = mapped_column(Float, nullable=False)
    thermal_score: Mapped[float] = mapped_column(Float, nullable=False)
    vibration_score: Mapped[float] = mapped_column(Float, nullable=False)
    pressure_score: Mapped[float] = mapped_column(Float, nullable=False)
    electrical_score: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    active_breaches: Mapped[List[str]] = mapped_column(
        JSONType, default=list, nullable=False
    )
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, index=True, nullable=False
    )

    machine: Mapped["Machine"] = relationship("Machine", back_populates="health_scores")
    sensor_reading: Mapped[Optional["SensorReading"]] = relationship(
        "SensorReading", back_populates="health_score_snapshot"
    )


class Prediction(Base):
    __tablename__ = "ai_predictions"
    __table_args__ = (
        CheckConstraint(
            "failure_prob_7d >= 0.0 AND failure_prob_7d <= 100.0",
            name="chk_pred_prob_7d",
        ),
        CheckConstraint(
            "failure_prob_30d >= 0.0 AND failure_prob_30d <= 100.0",
            name="chk_pred_prob_30d",
        ),
        CheckConstraint(
            "failure_prob_90d >= 0.0 AND failure_prob_90d <= 100.0",
            name="chk_pred_prob_90d",
        ),
        CheckConstraint(
            "confidence_pct >= 0.0 AND confidence_pct <= 100.0",
            name="chk_pred_confidence",
        ),
        CheckConstraint("estimated_rul_hours >= 0", name="chk_pred_rul_non_negative"),
        Index(
            "ix_ai_predictions_machine_gen_desc",
            "machine_id",
            desc("generated_at"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    machine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("machines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    sensor_reading_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True
    )
    model_name: Mapped[str] = mapped_column(
        String(100), default="jarvis-hybrid-rul", nullable=False
    )
    model_version: Mapped[str] = mapped_column(
        String(40), default="v2.4.0", nullable=False
    )
    failure_prob_7d: Mapped[float] = mapped_column(Float, nullable=False)
    failure_prob_30d: Mapped[float] = mapped_column(Float, nullable=False)
    failure_prob_90d: Mapped[float] = mapped_column(Float, nullable=False)
    estimated_rul_hours: Mapped[int] = mapped_column(Integer, nullable=False)
    confidence_pct: Mapped[float] = mapped_column(Float, nullable=False)
    primary_failure_mode: Mapped[str] = mapped_column(String(200), nullable=False)
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    evaluation_metadata: Mapped[Dict[str, Any]] = mapped_column(
        JSONType, default=dict, nullable=False
    )
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, index=True, nullable=False
    )

    machine: Mapped["Machine"] = relationship("Machine", back_populates="predictions")
    sensor_reading: Mapped[Optional["SensorReading"]] = relationship(
        "SensorReading", back_populates="predictions"
    )


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        CheckConstraint(
            "severity IN ('Low', 'Medium', 'High', 'Critical')",
            name="chk_alerts_severity",
        ),
        CheckConstraint(
            "status IN ('Active', 'Reviewed', 'Resolved')",
            name="chk_alerts_status",
        ),
        CheckConstraint(
            "metric IN ('Temperature', 'Vibration', 'Pressure', 'RPM', 'Current', 'AI Risk')",
            name="chk_alerts_metric",
        ),
        Index("ix_alerts_status_severity", "status", "severity"),
        Index("ix_alerts_metric", "metric"),
        Index("ix_alerts_machine_created_desc", "machine_id", desc("created_at")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    machine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("machines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    sensor_reading_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True
    )
    severity: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="Active", index=True, nullable=False
    )
    metric: Mapped[str] = mapped_column(String(64), nullable=False)
    measured_value: Mapped[str] = mapped_column(String(64), nullable=False)
    threshold_value: Mapped[str] = mapped_column(String(64), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    reviewed_by_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    machine: Mapped["Machine"] = relationship("Machine", back_populates="alerts")
    sensor_reading: Mapped[Optional["SensorReading"]] = relationship(
        "SensorReading", back_populates="alerts"
    )
    work_orders: Mapped[List["WorkOrder"]] = relationship(
        "WorkOrder", back_populates="alert"
    )


class WorkOrder(Base):
    __tablename__ = "maintenance_work_orders"
    __table_args__ = (
        CheckConstraint(
            "priority IN ('Critical', 'High', 'Medium', 'Low')",
            name="chk_wo_priority",
        ),
        CheckConstraint(
            "status IN ('Pending Review', 'Approved', 'Assigned', 'In Progress', 'Completed', 'Rejected')",
            name="chk_wo_status",
        ),
        CheckConstraint(
            "approval_status IN ('pending_review', 'approved', 'rejected')",
            name="chk_wo_approval_status",
        ),
        CheckConstraint(
            "related_sensor IN ('Temperature', 'Vibration', 'Pressure', 'RPM', 'Current', 'AI Risk', 'General')",
            name="chk_wo_related_sensor",
        ),
        CheckConstraint("estimated_hours > 0.0", name="chk_wo_estimated_hours"),
        CheckConstraint(
            "status NOT IN ('Approved', 'Assigned', 'In Progress', 'Completed') OR "
            "(approval_status = 'approved' AND approved_by_id IS NOT NULL)",
            name="chk_wo_approval_required_before_dispatch",
        ),
        CheckConstraint(
            "status NOT IN ('Assigned', 'In Progress', 'Completed') OR "
            "assigned_to_id IS NOT NULL",
            name="chk_wo_assignment_required_before_execution",
        ),
        Index("ix_mwo_approval_status", "approval_status", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    machine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("machines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    alert_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("alerts.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    related_sensor: Mapped[str] = mapped_column(String(64), default="General", nullable=False)
    recommended_inspection: Mapped[str] = mapped_column(Text, default="", nullable=False)
    priority: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="Pending Review", index=True, nullable=False
    )
    approval_status: Mapped[str] = mapped_column(
        String(32), default="pending_review", nullable=False
    )
    requested_by_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    approved_by_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    assigned_by_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    assigned_to_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    estimated_hours: Mapped[float] = mapped_column(Float, default=4.0, nullable=False)
    scheduled_inspection: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    due_date: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    approved_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    assigned_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    approval_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    machine: Mapped["Machine"] = relationship("Machine", back_populates="work_orders")
    alert: Mapped[Optional["Alert"]] = relationship("Alert", back_populates="work_orders")
    requested_by: Mapped[Optional["User"]] = relationship(
        "User", foreign_keys=[requested_by_id], back_populates="requested_work_orders"
    )
    approved_by: Mapped[Optional["User"]] = relationship(
        "User", foreign_keys=[approved_by_id], back_populates="approved_work_orders"
    )
    assigned_by: Mapped[Optional["User"]] = relationship(
        "User", foreign_keys=[assigned_by_id]
    )
    assigned_to: Mapped[Optional["User"]] = relationship(
        "User", foreign_keys=[assigned_to_id], back_populates="assigned_work_orders"
    )
    history_events: Mapped[List["WorkOrderHistory"]] = relationship(
        "WorkOrderHistory",
        back_populates="work_order",
        cascade="all, delete-orphan",
        order_by="desc(WorkOrderHistory.created_at)",
    )


class WorkOrderHistory(Base):
    __tablename__ = "work_order_history"
    __table_args__ = (
        CheckConstraint(
            "action IN ('created', 'approved', 'rejected', 'assigned', 'started', 'completed', 'status_changed')",
            name="chk_woh_action",
        ),
        Index(
            "ix_work_order_history_wo_created_desc",
            "work_order_id",
            desc("created_at"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    work_order_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("maintenance_work_orders.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    actor_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    previous_status: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    new_status: Mapped[str] = mapped_column(String(32), nullable=False)
    previous_approval_status: Mapped[Optional[str]] = mapped_column(
        String(32), nullable=True
    )
    new_approval_status: Mapped[str] = mapped_column(String(32), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    work_order: Mapped["WorkOrder"] = relationship(
        "WorkOrder", back_populates="history_events"
    )
    actor: Mapped[Optional["User"]] = relationship(
        "User", back_populates="work_order_events"
    )


class AssistantConversation(Base):
    __tablename__ = "assistant_conversations"
    __table_args__ = (
        Index(
            "ix_assistant_conv_user_created_desc",
            "user_id",
            desc("created_at"),
        ),
        Index("ix_assistant_conv_session", "session_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    machine_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("machines.id", ondelete="SET NULL"), index=True, nullable=True
    )
    user_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    assistant_response: Mapped[str] = mapped_column(Text, nullable=False)
    response_source: Mapped[str] = mapped_column(String(64), nullable=False)
    referenced_machines: Mapped[List[str]] = mapped_column(
        JSONType, default=list, nullable=False
    )
    contains_simulated_data: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )
    sql_execution_attempted: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    user: Mapped[Optional["User"]] = relationship(
        "User", back_populates="assistant_conversations"
    )
    machine: Mapped[Optional["Machine"]] = relationship(
        "Machine", back_populates="assistant_conversations"
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        CheckConstraint(
            "outcome IN ('success', 'denied', 'blocked')",
            name="chk_audit_logs_outcome",
        ),
        Index("ix_audit_logs_actor_created_desc", "actor_id", desc("created_at")),
        Index("ix_audit_logs_resource", "resource_type", "resource_id"),
        Index("ix_audit_logs_action_created_desc", "action", desc("created_at")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    actor_role: Mapped[str] = mapped_column(String(32), default="anonymous", nullable=False)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(64), nullable=False)
    resource_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    outcome: Mapped[str] = mapped_column(String(24), default="success", nullable=False)
    details: Mapped[Dict[str, Any]] = mapped_column(
        JSONType, default=dict, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, index=True, nullable=False
    )

    actor: Mapped[Optional["User"]] = relationship("User", back_populates="audit_logs")
