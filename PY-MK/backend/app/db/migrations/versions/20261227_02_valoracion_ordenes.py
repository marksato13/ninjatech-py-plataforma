"""Valoración del cliente al terminar una orden de trabajo (D-44).

Solo añade una tabla. Bajar la quita entera, con las valoraciones.
"""

import sqlalchemy as sa
from alembic import op

revision = "20261227_02"
down_revision = "20261227_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "work_order_ratings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("work_order_id", sa.Integer(), sa.ForeignKey("work_orders.id", ondelete="CASCADE"),
                  nullable=False, unique=True),
        sa.Column("client_id", sa.Integer(), sa.ForeignKey("clients.id"), nullable=False),
        sa.Column("score", sa.SmallInteger(), nullable=False),
        sa.Column("comment", sa.String(length=500), nullable=True),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("score >= 1 AND score <= 5", name="score"),
    )
    op.create_index("ix_work_order_ratings_org_created", "work_order_ratings", ["organization_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_work_order_ratings_org_created", table_name="work_order_ratings")
    op.drop_table("work_order_ratings")
