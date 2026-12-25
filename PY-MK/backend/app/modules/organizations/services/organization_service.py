"""Reglas de Organizaciones: cada quien ve solo la suya."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.organization import Organization
from app.modules.auth.schemas import CurrentUser
from app.modules.organizations.schemas import OrganizationRead


def list_organizations(db: Session, current_user: CurrentUser) -> list[OrganizationRead]:
    return [
        OrganizationRead.model_validate(item)
        for item in db.scalars(
            select(Organization).where(Organization.id == current_user.organization_id)
        ).all()
    ]
