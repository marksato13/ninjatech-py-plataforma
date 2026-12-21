"""29-P5: marca de enlace caído del catálogo, sin eliminar el enlace."""

import sqlalchemy as sa
from alembic import op

revision = "20261222_11"
down_revision = "20261222_10"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("catalog_device_links") as batch:
        batch.add_column(sa.Column("broken_since", sa.DateTime(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("catalog_device_links") as batch:
        batch.drop_column("broken_since")
