"""Relaciona servicios con habilidades requeridas y personas proveedoras."""

import sqlalchemy as sa
from alembic import op

revision = "20261229_02"
down_revision = "20261229_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "service_required_skills",
        sa.Column("service_id", sa.Integer(), sa.ForeignKey("services.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("skill_id", sa.Integer(), sa.ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("minimum_level", sa.SmallInteger(), nullable=False),
        sa.CheckConstraint("minimum_level BETWEEN 1 AND 5", name="minimum_level"),
    )
    op.create_index("ix_service_required_skills_skill_id", "service_required_skills", ["skill_id"])
    op.create_table(
        "service_providers",
        sa.Column("service_id", sa.Integer(), sa.ForeignKey("services.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
    )
    op.create_index("ix_service_providers_user_id", "service_providers", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_service_providers_user_id", table_name="service_providers")
    op.drop_table("service_providers")
    op.drop_index("ix_service_required_skills_skill_id", table_name="service_required_skills")
    op.drop_table("service_required_skills")
