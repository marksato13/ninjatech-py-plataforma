"""Conserva la oferta cotizada y clasifica las partidas sin alterar importes anteriores."""

import sqlalchemy as sa
from alembic import op

revision = "20261229_03"
down_revision = "20261229_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("work_requests") as batch:
        batch.add_column(sa.Column("service_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("service_request_id", sa.Integer(), nullable=True))
        batch.create_index("ix_work_requests_service_id", ["service_id"])
        batch.create_unique_constraint("uq_work_requests_service_request_id", ["service_request_id"])
        batch.create_foreign_key("fk_work_requests_service", "services", ["service_id"], ["id"])
        batch.create_foreign_key("fk_work_requests_service_request", "service_requests", ["service_request_id"], ["id"])
    op.add_column("quotes", sa.Column("catalog_snapshot", sa.JSON(), nullable=True))
    op.add_column("quote_items", sa.Column("billing", sa.String(16), nullable=False, server_default="standard"))


def downgrade() -> None:
    op.drop_column("quote_items", "billing")
    op.drop_column("quotes", "catalog_snapshot")
    with op.batch_alter_table("work_requests") as batch:
        batch.drop_constraint("fk_work_requests_service_request", type_="foreignkey")
        batch.drop_constraint("fk_work_requests_service", type_="foreignkey")
        batch.drop_constraint("uq_work_requests_service_request_id", type_="unique")
        batch.drop_index("ix_work_requests_service_id")
        batch.drop_column("service_request_id")
        batch.drop_column("service_id")
