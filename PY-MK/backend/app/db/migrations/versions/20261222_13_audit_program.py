"""26-P2: programa de trabajo de una auditoría (pruebas por objetivo COBIT)."""

import sqlalchemy as sa
from alembic import op

revision = "20261222_13"
down_revision = "20261222_12"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "audit_program_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("audit_id", sa.Integer(), sa.ForeignKey("audits.id", ondelete="CASCADE"), nullable=False),
        sa.Column("objective_code", sa.String(length=10), nullable=False),
        sa.Column("procedure", sa.Text(), nullable=False),
        sa.Column("assigned_to", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("result", sa.String(length=30), nullable=False, server_default="not_tested"),
        sa.Column("maturity_level", sa.Integer(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("tested_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("maturity_level IS NULL OR (maturity_level >= 0 AND maturity_level <= 5)", name="ck_audit_program_maturity"),
    )
    op.create_index("ix_audit_program_items_audit_id", "audit_program_items", ["audit_id"])
    op.create_index("ix_audit_program_items_assigned_to", "audit_program_items", ["assigned_to"])


def downgrade() -> None:
    op.drop_index("ix_audit_program_items_assigned_to", table_name="audit_program_items")
    op.drop_index("ix_audit_program_items_audit_id", table_name="audit_program_items")
    op.drop_table("audit_program_items")
