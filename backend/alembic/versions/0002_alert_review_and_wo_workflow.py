"""Upgrade alerts to Low/Medium/High/Critical + Reviewed and work orders to staged human workflow."""

from alembic import op
import sqlalchemy as sa


revision = "0002_alert_review_and_wo_workflow"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("alerts") as batch_op:
        batch_op.alter_column("acknowledged_by_id", new_column_name="reviewed_by_id")
        batch_op.alter_column("acknowledged_at", new_column_name="reviewed_at")

    op.execute("UPDATE alerts SET severity = 'Low' WHERE severity = 'Info'")
    op.execute("UPDATE alerts SET severity = 'Medium' WHERE severity IN ('Warning', 'Advisory')")
    op.execute("UPDATE alerts SET status = 'Reviewed' WHERE status = 'Acknowledged'")
    op.create_index("ix_alerts_metric", "alerts", ["metric"], unique=False)

    with op.batch_alter_table("maintenance_work_orders") as batch_op:
        batch_op.add_column(
            sa.Column("related_sensor", sa.String(length=64), nullable=False, server_default="General")
        )
        batch_op.add_column(
            sa.Column("recommended_inspection", sa.Text(), nullable=False, server_default="")
        )
        batch_op.add_column(
            sa.Column("scheduled_inspection", sa.DateTime(timezone=True), nullable=True)
        )
        batch_op.add_column(sa.Column("assigned_by_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True))

    op.execute(
        "UPDATE maintenance_work_orders SET approval_status = 'pending_review' WHERE approval_status = 'pending_approval'"
    )
    op.execute(
        "UPDATE maintenance_work_orders SET status = 'Pending Review' WHERE status = 'Open'"
    )
    op.execute(
        "UPDATE maintenance_work_orders SET status = 'Assigned' WHERE status = 'Scheduled'"
    )
    op.execute(
        "UPDATE maintenance_work_orders SET status = 'Rejected' WHERE status = 'Cancelled'"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE maintenance_work_orders SET approval_status = 'pending_approval' WHERE approval_status = 'pending_review'"
    )
    op.execute("UPDATE maintenance_work_orders SET status = 'Open' WHERE status = 'Pending Review'")
    op.execute("UPDATE maintenance_work_orders SET status = 'Scheduled' WHERE status = 'Assigned'")
    op.execute("UPDATE maintenance_work_orders SET status = 'Cancelled' WHERE status = 'Rejected'")

    with op.batch_alter_table("maintenance_work_orders") as batch_op:
        batch_op.drop_column("completed_at")
        batch_op.drop_column("assigned_at")
        batch_op.drop_column("assigned_by_id")
        batch_op.drop_column("scheduled_inspection")
        batch_op.drop_column("recommended_inspection")
        batch_op.drop_column("related_sensor")

    op.drop_index("ix_alerts_metric", table_name="alerts")
    op.execute("UPDATE alerts SET status = 'Acknowledged' WHERE status = 'Reviewed'")
    with op.batch_alter_table("alerts") as batch_op:
        batch_op.alter_column("reviewed_by_id", new_column_name="acknowledged_by_id")
        batch_op.alter_column("reviewed_at", new_column_name="acknowledged_at")
