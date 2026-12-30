"""Avisos del cliente en el portal: lo que cada persona ya leyó (D-45).

Solo añade una tabla. Bajar la quita entera, y con ella las marcas de leído;
los avisos no se pierden porque se calculan de lo que ya existe.
"""

import sqlalchemy as sa
from alembic import op

revision = "20261230_01"
down_revision = "20261229_07"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "client_notice_reads",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("notice_key", sa.String(length=80), nullable=False),
        sa.Column("read_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("user_id", "notice_key", name="uq_client_notice_reads_user_key"),
    )
    op.create_index("ix_client_notice_reads_org", "client_notice_reads", ["organization_id"])


def downgrade() -> None:
    op.drop_index("ix_client_notice_reads_org", table_name="client_notice_reads")
    op.drop_table("client_notice_reads")
