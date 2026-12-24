"""Las líneas de negocio que le corresponden a una persona."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.enums import RoleCode
from app.modules.auth.schemas import CurrentUser


def lineas_de(db: Session, user: CurrentUser) -> list[BusinessLine]:
    """Líneas encendidas que le corresponden. El super_admin, todas."""
    stmt = select(BusinessLine).where(
        BusinessLine.organization_id == user.organization_id, BusinessLine.is_active.is_(True)
    )
    if user.role != RoleCode.SUPER_ADMIN.value:
        stmt = stmt.join(UserLine, UserLine.line_id == BusinessLine.id).where(UserLine.user_id == user.id)
    return list(db.scalars(stmt.order_by(BusinessLine.id)).all())
