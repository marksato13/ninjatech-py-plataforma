"""01-P-06. Vincular una identidad de Google a una sola cuenta activa."""

import sqlalchemy as sa
from alembic import op

revision = "20261222_14"
down_revision = "20261222_13"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("google_subject", sa.String(255), nullable=True))
    op.create_unique_constraint("uq_users_google_subject", "users", ["google_subject"])


def downgrade() -> None:
    op.drop_constraint("uq_users_google_subject", "users", type_="unique")
    op.drop_column("users", "google_subject")
