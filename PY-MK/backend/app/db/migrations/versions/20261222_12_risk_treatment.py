"""25-P3: controles del SGSI por riesgo y aceptación formal del riesgo."""

import sqlalchemy as sa
from alembic import op

revision = "20261222_12"
down_revision = "20261222_11"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "risk_controls",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("risk_id", sa.Integer(), sa.ForeignKey("risks.id", ondelete="CASCADE"), nullable=False),
        sa.Column("control_id", sa.Integer(), sa.ForeignKey("compliance_controls.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("owner_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="planned"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("risk_id", "control_id", name="uq_risk_control_pair"),
    )
    op.create_index("ix_risk_controls_risk_id", "risk_controls", ["risk_id"])
    with op.batch_alter_table("risks") as batch:
        batch.add_column(sa.Column("acceptance_justification", sa.Text(), nullable=True))
        batch.add_column(sa.Column("accepted_by_user_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("accepted_at", sa.DateTime(), nullable=True))
        batch.create_foreign_key("fk_risks_accepted_by_user_id_users", "users", ["accepted_by_user_id"], ["id"], ondelete="SET NULL")


def downgrade() -> None:
    with op.batch_alter_table("risks") as batch:
        batch.drop_constraint("fk_risks_accepted_by_user_id_users", type_="foreignkey")
        batch.drop_column("accepted_at")
        batch.drop_column("accepted_by_user_id")
        batch.drop_column("acceptance_justification")
    op.drop_index("ix_risk_controls_risk_id", table_name="risk_controls")
    op.drop_table("risk_controls")
