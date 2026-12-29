"""Presupuestos técnicos internos y confirmación de hitos de pago."""
import sqlalchemy as sa
from alembic import op

revision = "20261229_05"
down_revision = "20261229_04"
branch_labels = None
depends_on = None


def _key(name, target):
    return sa.Column(name, sa.Integer(), sa.ForeignKey(target + ".id"), nullable=False)


def _project():
    return (sa.Column("id", sa.Integer(), primary_key=True),
            _key("organization_id", "organizations"), _key("project_id", "projects"))


def upgrade():
    op.create_table(
        "estimates", *_project(),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        _key("created_by", "users"),
        sa.Column("reviewed_by", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("reviewed_at", sa.DateTime()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("project_id", "version"),
    )
    op.create_table(
        "estimate_items", sa.Column("id", sa.Integer(), primary_key=True),
        _key("estimate_id", "estimates"),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("role", sa.String(100), nullable=False),
        sa.Column("hours", sa.Numeric(8, 2), nullable=False),
        sa.Column("unit_cost", sa.Numeric(12, 2), nullable=False),
        sa.Column("risk_percent", sa.Numeric(5, 2), nullable=False),
        sa.Column("recurring", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_estimate_items_estimate_id", "estimate_items", ["estimate_id"])
    op.create_table(
        "rate_cards", *_project(),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("role", sa.String(100), nullable=False),
        sa.Column("unit_cost", sa.Numeric(12, 2), nullable=False),
        sa.UniqueConstraint("project_id", "currency", "role"),
    )
    op.create_table(
        "estimate_hours", *_project(), _key("user_id", "users"),
        sa.Column("role", sa.String(100), nullable=False),
        sa.Column("hours", sa.Numeric(8, 2), nullable=False),
        sa.UniqueConstraint("project_id", "user_id", "role"),
    )
    op.create_table(
        "estimate_batches", *_project(), _key("estimate_id", "estimates"),
        sa.Column("milestone_ids", sa.JSON(), nullable=False),
        _key("confirmed_by", "users"),
        sa.Column("confirmed_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("project_id"),
    )


def downgrade():
    for name in ("estimate_batches", "estimate_hours", "rate_cards", "estimate_items", "estimates"):
        op.drop_table(name)
