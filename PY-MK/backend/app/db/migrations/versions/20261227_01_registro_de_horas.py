"""Registro de horas en tareas y órdenes de trabajo (D-43).

Solo añade una tabla. Bajar la quita entera, con las horas anotadas.
"""

import sqlalchemy as sa
from alembic import op

revision = "20261227_01"
down_revision = "20261224_04"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "time_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("task_id", sa.Integer(), sa.ForeignKey("project_tasks.id", ondelete="SET NULL"), nullable=True),
        sa.Column("work_order_id", sa.Integer(), sa.ForeignKey("work_orders.id", ondelete="SET NULL"), nullable=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("work_date", sa.Date(), nullable=False),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("minutes > 0 AND minutes <= 1440", name="minutes"),
    )
    op.create_index("ix_time_entries_org_user_date", "time_entries", ["organization_id", "user_id", "work_date"])
    op.create_index("ix_time_entries_project", "time_entries", ["project_id"])
    op.create_index("ix_time_entries_task", "time_entries", ["task_id"])
    op.create_index("ix_time_entries_work_order", "time_entries", ["work_order_id"])


def downgrade() -> None:
    op.drop_index("ix_time_entries_work_order", table_name="time_entries")
    op.drop_index("ix_time_entries_task", table_name="time_entries")
    op.drop_index("ix_time_entries_project", table_name="time_entries")
    op.drop_index("ix_time_entries_org_user_date", table_name="time_entries")
    op.drop_table("time_entries")
