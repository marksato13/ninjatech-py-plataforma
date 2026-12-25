"""Consulta del catálogo de problemas de red."""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.enums import RoleCode
from app.db.models.netdoctor import NetdoctorIssue

ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)


def list_issues(db: Session, category: str | None, vendor: str | None) -> list[NetdoctorIssue]:
    stmt = select(NetdoctorIssue).order_by(NetdoctorIssue.code)
    if category:
        stmt = stmt.where(NetdoctorIssue.category == category)
    issues = list(db.scalars(stmt))
    if vendor:
        issues = [i for i in issues if vendor in i.diagnostic_commands]
    return issues


def get_issue(db: Session, code: str) -> NetdoctorIssue:
    issue = db.scalar(select(NetdoctorIssue).where(NetdoctorIssue.code == code.upper()))
    if not issue:
        raise HTTPException(404, "Problema no encontrado en el catálogo")
    return issue
