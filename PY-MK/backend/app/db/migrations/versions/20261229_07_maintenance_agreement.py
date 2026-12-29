"""Acuerdos de mantenimiento por mes sin activar condiciones por defecto."""
import sqlalchemy as sa
from alembic import op

revision = "20261229_07"
down_revision = "20261229_06"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "maintenance_agreements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("system_id", sa.Integer(), sa.ForeignKey("client_systems.id"), nullable=False),
        sa.Column("month", sa.String(7), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("policy", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.UniqueConstraint("organization_id", "system_id", "month", "revision", name="uq_maintenance_month_revision"),
    )


def downgrade():
    op.drop_table("maintenance_agreements")
