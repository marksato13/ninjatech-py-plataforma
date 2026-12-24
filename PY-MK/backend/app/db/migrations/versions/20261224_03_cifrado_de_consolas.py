"""30-P1. Credenciales de las consolas, cifradas."""

import sqlalchemy as sa
from alembic import op

revision = "20261224_03"
down_revision = "20261224_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("integrations", sa.Column("credentials_encrypted", sa.Text(), nullable=True))
    op.add_column("integrations", sa.Column("credentials_updated_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("integrations", "credentials_updated_at")
    op.drop_column("integrations", "credentials_encrypted")
