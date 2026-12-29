"""Tipos, composición y referencias privadas versionadas del catálogo."""

import sqlalchemy as sa
from alembic import op

revision = "20261229_01"
down_revision = "20261227_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("services", "service_revisions"):
        op.add_column(table, sa.Column("offer_details", sa.JSON(), nullable=True))


def downgrade() -> None:
    for table in ("service_revisions", "services"):
        op.drop_column(table, "offer_details")
