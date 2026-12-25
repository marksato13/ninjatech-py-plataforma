"""20-P-12. Versiones de los servicios: borrador, aprobación e historial."""

import sqlalchemy as sa
from alembic import op

revision = "20261224_01"
down_revision = "20261222_14"
branch_labels = None
depends_on = None

ABIERTA = sa.text("status IN ('draft', 'submitted')")
PUBLICADA = sa.text("status = 'published'")


def upgrade() -> None:
    op.create_table(
        "service_revisions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("service_id", sa.Integer(), sa.ForeignKey("services.id", ondelete="CASCADE"), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("edit_version", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("category", sa.String(80), nullable=True),
        sa.Column("summary", sa.String(255), nullable=True),
        sa.Column("description", sa.String(1000), nullable=True),
        sa.Column("price_label", sa.String(80), nullable=True),
        sa.Column("is_public", sa.Boolean(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("review_note", sa.String(500), nullable=True),
        sa.Column("edited_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("approved_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("approved_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("status IN ('draft', 'submitted', 'published', 'superseded')", name="status"),
        sa.UniqueConstraint("service_id", "revision", name="uq_service_revisions_revision"),
    )
    op.create_index("ix_service_revisions_organization_id", "service_revisions", ["organization_id"])
    op.create_index("uq_service_revisions_open", "service_revisions", ["service_id"], unique=True,
                    postgresql_where=ABIERTA, sqlite_where=ABIERTA)
    op.create_index("uq_service_revisions_published", "service_revisions", ["service_id"], unique=True,
                    postgresql_where=PUBLICADA, sqlite_where=PUBLICADA)


def downgrade() -> None:
    op.drop_table("service_revisions")