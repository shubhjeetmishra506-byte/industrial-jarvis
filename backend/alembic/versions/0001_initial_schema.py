"""Initial Industrial JARVIS 11-table PostgreSQL schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-02 00:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False, server_default="viewer"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "role IN ('admin', 'supervisor', 'engineer', 'operator', 'viewer')",
            name="chk_users_role",
        ),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "factories",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("location", sa.String(length=150), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default="UTC"),
        sa.Column("manager_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_factories_code", "factories", ["code"], unique=True)

    op.create_table(
        "machines",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("machine_code", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("machine_type", sa.String(length=100), nullable=False),
        sa.Column("zone", sa.String(length=80), nullable=False),
        sa.Column("production_line", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="Healthy"),
        sa.Column("health_score", sa.Float(), nullable=False, server_default="100.0"),
        sa.Column("failure_risk_pct", sa.Float(), nullable=False, server_default="5.0"),
        sa.Column("rul_hours", sa.Integer(), nullable=False, server_default="2000"),
        sa.Column("factory_id", sa.Integer(), sa.ForeignKey("factories.id", ondelete="CASCADE"), nullable=False),
        sa.Column("last_maintenance_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status IN ('Healthy', 'Attention', 'High Risk')", name="chk_machines_status"),
        sa.CheckConstraint("health_score >= 0.0 AND health_score <= 100.0", name="chk_machines_health_range"),
        sa.CheckConstraint("failure_risk_pct >= 0.0 AND failure_risk_pct <= 100.0", name="chk_machines_risk_range"),
        sa.CheckConstraint("rul_hours >= 0", name="chk_machines_rul_non_negative"),
    )
    op.create_index("ix_machines_machine_code", "machines", ["machine_code"], unique=True)
    op.create_index("ix_machines_factory_id", "machines", ["factory_id"])
    op.create_index("ix_machines_factory_status", "machines", ["factory_id", "status"])

    op.create_table(
        "sensor_readings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("machine_id", sa.Integer(), sa.ForeignKey("machines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("temperature_c", sa.Float(), nullable=False),
        sa.Column("vibration_mm_s", sa.Float(), nullable=False),
        sa.Column("pressure_bar", sa.Float(), nullable=False),
        sa.Column("rpm", sa.Integer(), nullable=False),
        sa.Column("current_amps", sa.Float(), nullable=False),
        sa.Column("is_simulated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("data_source", sa.String(length=40), nullable=False, server_default="hardware_telemetry"),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("temperature_c >= -40.0 AND temperature_c <= 500.0", name="chk_sensor_temp_range"),
        sa.CheckConstraint("vibration_mm_s >= 0.0 AND vibration_mm_s <= 100.0", name="chk_sensor_vib_range"),
        sa.CheckConstraint("pressure_bar >= 0.0 AND pressure_bar <= 1000.0", name="chk_sensor_press_range"),
        sa.CheckConstraint("rpm >= 0 AND rpm <= 50000", name="chk_sensor_rpm_range"),
        sa.CheckConstraint("current_amps >= 0.0 AND current_amps <= 1000.0", name="chk_sensor_current_range"),
        sa.CheckConstraint("data_source IN ('hardware_telemetry', 'simulated')", name="chk_sensor_data_source"),
    )
    op.create_index("ix_sensor_readings_machine_id", "sensor_readings", ["machine_id"])
    op.create_index("ix_sensor_readings_recorded_at", "sensor_readings", ["recorded_at"])
    op.create_index(
        "ix_sensor_readings_machine_recorded_desc",
        "sensor_readings",
        ["machine_id", sa.text("recorded_at DESC")],
    )

    op.create_table(
        "machine_health_scores",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("machine_id", sa.Integer(), sa.ForeignKey("machines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sensor_reading_id", sa.Integer(), sa.ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True),
        sa.Column("health_score", sa.Float(), nullable=False),
        sa.Column("thermal_score", sa.Float(), nullable=False),
        sa.Column("vibration_score", sa.Float(), nullable=False),
        sa.Column("pressure_score", sa.Float(), nullable=False),
        sa.Column("electrical_score", sa.Float(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("active_breaches", json_type, nullable=False, server_default="[]"),
        sa.Column("is_simulated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("evaluated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("health_score >= 0.0 AND health_score <= 100.0", name="chk_mhs_health_score"),
        sa.CheckConstraint("thermal_score >= 0.0 AND thermal_score <= 100.0", name="chk_mhs_thermal_score"),
        sa.CheckConstraint("vibration_score >= 0.0 AND vibration_score <= 100.0", name="chk_mhs_vibration_score"),
        sa.CheckConstraint("pressure_score >= 0.0 AND pressure_score <= 100.0", name="chk_mhs_pressure_score"),
        sa.CheckConstraint("electrical_score >= 0.0 AND electrical_score <= 100.0", name="chk_mhs_electrical_score"),
        sa.CheckConstraint("status IN ('Healthy', 'Attention', 'High Risk')", name="chk_mhs_status"),
    )
    op.create_index("ix_machine_health_scores_machine_id", "machine_health_scores", ["machine_id"])
    op.create_index("ix_machine_health_scores_evaluated_at", "machine_health_scores", ["evaluated_at"])
    op.create_index(
        "ix_machine_health_scores_machine_eval_desc",
        "machine_health_scores",
        ["machine_id", sa.text("evaluated_at DESC")],
    )

    op.create_table(
        "ai_predictions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("machine_id", sa.Integer(), sa.ForeignKey("machines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sensor_reading_id", sa.Integer(), sa.ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True),
        sa.Column("model_name", sa.String(length=100), nullable=False, server_default="jarvis-hybrid-rul"),
        sa.Column("model_version", sa.String(length=40), nullable=False, server_default="v2.4.0"),
        sa.Column("failure_prob_7d", sa.Float(), nullable=False),
        sa.Column("failure_prob_30d", sa.Float(), nullable=False),
        sa.Column("failure_prob_90d", sa.Float(), nullable=False),
        sa.Column("estimated_rul_hours", sa.Integer(), nullable=False),
        sa.Column("confidence_pct", sa.Float(), nullable=False),
        sa.Column("primary_failure_mode", sa.String(length=200), nullable=False),
        sa.Column("recommended_action", sa.Text(), nullable=False),
        sa.Column("evaluation_metadata", json_type, nullable=False, server_default="{}"),
        sa.Column("is_simulated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("generated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("failure_prob_7d >= 0.0 AND failure_prob_7d <= 100.0", name="chk_pred_prob_7d"),
        sa.CheckConstraint("failure_prob_30d >= 0.0 AND failure_prob_30d <= 100.0", name="chk_pred_prob_30d"),
        sa.CheckConstraint("failure_prob_90d >= 0.0 AND failure_prob_90d <= 100.0", name="chk_pred_prob_90d"),
        sa.CheckConstraint("confidence_pct >= 0.0 AND confidence_pct <= 100.0", name="chk_pred_confidence"),
        sa.CheckConstraint("estimated_rul_hours >= 0", name="chk_pred_rul_non_negative"),
    )
    op.create_index("ix_ai_predictions_machine_id", "ai_predictions", ["machine_id"])
    op.create_index("ix_ai_predictions_generated_at", "ai_predictions", ["generated_at"])
    op.create_index(
        "ix_ai_predictions_machine_gen_desc",
        "ai_predictions",
        ["machine_id", sa.text("generated_at DESC")],
    )

    op.create_table(
        "alerts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("machine_id", sa.Integer(), sa.ForeignKey("machines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sensor_reading_id", sa.Integer(), sa.ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True),
        sa.Column("severity", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="Active"),
        sa.Column("metric", sa.String(length=64), nullable=False),
        sa.Column("measured_value", sa.String(length=64), nullable=False),
        sa.Column("threshold_value", sa.String(length=64), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("is_simulated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("acknowledged_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("severity IN ('Info', 'Warning', 'Critical')", name="chk_alerts_severity"),
        sa.CheckConstraint("status IN ('Active', 'Acknowledged', 'Resolved')", name="chk_alerts_status"),
    )
    op.create_index("ix_alerts_machine_id", "alerts", ["machine_id"])
    op.create_index("ix_alerts_status", "alerts", ["status"])
    op.create_index("ix_alerts_status_severity", "alerts", ["status", "severity"])
    op.create_index("ix_alerts_machine_created_desc", "alerts", ["machine_id", sa.text("created_at DESC")])

    op.create_table(
        "maintenance_work_orders",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("machine_id", sa.Integer(), sa.ForeignKey("machines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("alert_id", sa.Integer(), sa.ForeignKey("alerts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("priority", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="Open"),
        sa.Column("approval_status", sa.String(length=32), nullable=False, server_default="pending_approval"),
        sa.Column("requested_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("approved_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("assigned_to_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("estimated_hours", sa.Float(), nullable=False, server_default="4.0"),
        sa.Column("due_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approval_notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("priority IN ('Critical', 'High', 'Medium', 'Low')", name="chk_wo_priority"),
        sa.CheckConstraint(
            "status IN ('Open', 'Scheduled', 'In Progress', 'Completed', 'Cancelled')",
            name="chk_wo_status",
        ),
        sa.CheckConstraint(
            "approval_status IN ('pending_approval', 'approved', 'rejected')",
            name="chk_wo_approval_status",
        ),
        sa.CheckConstraint("estimated_hours > 0.0", name="chk_wo_estimated_hours"),
        sa.CheckConstraint(
            "status NOT IN ('Scheduled', 'In Progress', 'Completed') OR "
            "(approval_status = 'approved' AND approved_by_id IS NOT NULL AND assigned_to_id IS NOT NULL)",
            name="chk_wo_execution_requires_approval",
        ),
    )
    op.create_index("ix_maintenance_work_orders_machine_id", "maintenance_work_orders", ["machine_id"])
    op.create_index("ix_maintenance_work_orders_status", "maintenance_work_orders", ["status"])
    op.create_index("ix_mwo_approval_status", "maintenance_work_orders", ["approval_status", "status"])

    op.create_table(
        "work_order_history",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "work_order_id",
            sa.Integer(),
            sa.ForeignKey("maintenance_work_orders.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column("previous_status", sa.String(length=32), nullable=True),
        sa.Column("new_status", sa.String(length=32), nullable=False),
        sa.Column("previous_approval_status", sa.String(length=32), nullable=True),
        sa.Column("new_approval_status", sa.String(length=32), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "action IN ('created', 'approved', 'rejected', 'assigned', 'status_changed')",
            name="chk_woh_action",
        ),
    )
    op.create_index("ix_work_order_history_work_order_id", "work_order_history", ["work_order_id"])
    op.create_index(
        "ix_work_order_history_wo_created_desc",
        "work_order_history",
        ["work_order_id", sa.text("created_at DESC")],
    )

    op.create_table(
        "assistant_conversations",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("session_id", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("machine_id", sa.Integer(), sa.ForeignKey("machines.id", ondelete="SET NULL"), nullable=True),
        sa.Column("user_prompt", sa.Text(), nullable=False),
        sa.Column("assistant_response", sa.Text(), nullable=False),
        sa.Column("response_source", sa.String(length=64), nullable=False),
        sa.Column("referenced_machines", json_type, nullable=False, server_default="[]"),
        sa.Column("contains_simulated_data", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("sql_execution_attempted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_assistant_conversations_session_id", "assistant_conversations", ["session_id"])
    op.create_index("ix_assistant_conversations_user_id", "assistant_conversations", ["user_id"])
    op.create_index("ix_assistant_conversations_machine_id", "assistant_conversations", ["machine_id"])
    op.create_index(
        "ix_assistant_conv_user_created_desc",
        "assistant_conversations",
        ["user_id", sa.text("created_at DESC")],
    )
    op.create_index("ix_assistant_conv_session", "assistant_conversations", ["session_id", "created_at"])

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("actor_role", sa.String(length=32), nullable=False, server_default="anonymous"),
        sa.Column("action", sa.String(length=80), nullable=False),
        sa.Column("resource_type", sa.String(length=64), nullable=False),
        sa.Column("resource_id", sa.String(length=64), nullable=True),
        sa.Column("outcome", sa.String(length=24), nullable=False, server_default="success"),
        sa.Column("details", json_type, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("outcome IN ('success', 'denied', 'blocked')", name="chk_audit_logs_outcome"),
    )
    op.create_index("ix_audit_logs_actor_id", "audit_logs", ["actor_id"])
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])
    op.create_index("ix_audit_logs_actor_created_desc", "audit_logs", ["actor_id", sa.text("created_at DESC")])
    op.create_index("ix_audit_logs_resource", "audit_logs", ["resource_type", "resource_id"])
    op.create_index("ix_audit_logs_action_created_desc", "audit_logs", ["action", sa.text("created_at DESC")])


def downgrade() -> None:
    op.drop_table("audit_logs")
    op.drop_table("assistant_conversations")
    op.drop_table("work_order_history")
    op.drop_table("maintenance_work_orders")
    op.drop_table("alerts")
    op.drop_table("ai_predictions")
    op.drop_table("machine_health_scores")
    op.drop_table("sensor_readings")
    op.drop_table("machines")
    op.drop_table("factories")
    op.drop_table("users")
