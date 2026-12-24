"""30-P1. Eventos de seguridad en una tabla propia, para filtrarlos."""

import sqlalchemy as sa
from alembic import op

revision = "20261224_02"
down_revision = "20261224_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "security_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("client_id", sa.Integer(), sa.ForeignKey("clients.id"), nullable=True),
        sa.Column("integration_id", sa.Integer(), sa.ForeignKey("integrations.id"), nullable=False),
        sa.Column("snapshot_id", sa.Integer(), sa.ForeignKey("collection_snapshots.id"), nullable=False),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column("source_tool", sa.String(80), nullable=False),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("severity", sa.String(10), nullable=False),
        sa.Column("source_ip", sa.String(64), nullable=True),
        sa.Column("rule_id", sa.String(80), nullable=True),
        sa.Column("rule_name", sa.String(255), nullable=False),
        sa.Column("extra", sa.Text(), nullable=True),
        sa.Column("is_simulated", sa.Boolean(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(), nullable=False),
        sa.Column("ingested_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("severity IN ('critical', 'high', 'medium', 'low', 'info')", name="severity"),
    )
    op.create_index("ix_security_events_org_occurred", "security_events", ["organization_id", "occurred_at"])
    op.create_index("ix_security_events_client", "security_events", ["client_id"])
    op.create_index("ix_security_events_integration", "security_events", ["integration_id"])
    op.create_index("ix_security_events_device", "security_events", ["device_id"])
    op.create_index("ix_security_events_snapshot", "security_events", ["snapshot_id"])


def downgrade() -> None:
    op.drop_table("security_events")
