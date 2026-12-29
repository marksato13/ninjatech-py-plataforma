"""Cada partida conserva la organización de su estimación, incluso en borradores anteriores."""
import sqlalchemy as sa
from alembic import op

revision = "20261229_06"
down_revision = "20261229_05"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("estimate_items", sa.Column("organization_id", sa.Integer(), nullable=True))
    op.execute(
        "UPDATE estimate_items SET organization_id = "
        "(SELECT organization_id FROM estimates WHERE estimates.id = estimate_items.estimate_id)"
    )
    with op.batch_alter_table("estimate_items") as batch:
        batch.alter_column("organization_id", existing_type=sa.Integer(), nullable=False)
        batch.create_foreign_key("fk_estimate_items_org", "organizations", ["organization_id"], ["id"])


def downgrade():
    with op.batch_alter_table("estimate_items") as batch:
        batch.drop_constraint("fk_estimate_items_org", type_="foreignkey")
        batch.drop_column("organization_id")
