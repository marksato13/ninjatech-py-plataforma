"""Informes guardados: quién los ve, su alta y su ejecución."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.alcance import limitar, ve_cliente
from app.core.time_utils import utcnow
from app.db.models.client_profile import ClientProfile
from app.db.models.enums import RoleCode
from app.db.models.report import AUTO_TEMPLATE, Report
from app.db.models.report_run import ReportRun
from app.db.repositories.base import Repository
from app.modules.auth.schemas import CurrentUser
from app.modules.reports.schemas import ReportCreate, ReportRead, ReportRunRead


class ReportService:
    def __init__(self, db: Session):
        self.db = db

    def _slugify(self, value: str) -> str:
        safe = "".join(
            ch if ch.isalnum() or ch in "-_" else "-" for ch in value.lower()
        )
        return "-".join(part for part in safe.split("-") if part)

    def generate_report_run(self, report: Report) -> ReportRun:
        timestamp = utcnow().strftime("%Y%m%d-%H%M%S")
        slug = self._slugify(report.title)
        report_run = ReportRun(
            report_id=report.id,
            status="completed",
            started_at=utcnow(),
            finished_at=utcnow(),
            output_file=f"generated/{slug}-{timestamp}.pdf",
            summary_json=json.dumps(
                {
                    "status": "generated",
                    "delivery": "manual",
                    "report_id": report.id,
                    "generated_at": utcnow().isoformat(),
                    "template": report.template_name,
                },
                ensure_ascii=True,
            ),
        )
        self.db.add(report_run)
        self.db.commit()
        self.db.refresh(report_run)
        return report_run


def list_report_runs(db: Session, current_user: CurrentUser) -> list[ReportRunRead]:
    if current_user.role == RoleCode.CLIENT.value:
        profile = db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == current_user.id)
        )
        if not profile:
            return []
        stmt = (
            select(ReportRun)
            .join(Report, ReportRun.report_id == Report.id)
            .where(Report.client_id == profile.client_id)
        )
    else:
        stmt = (
            select(ReportRun)
            .join(Report, ReportRun.report_id == Report.id)
            .where(Report.organization_id == current_user.organization_id)
        )
        stmt = limitar(stmt, current_user, Report.client_id)
    stmt = stmt.where(
        Report.organization_id == current_user.organization_id,
        Report.template_name.is_distinct_from(AUTO_TEMPLATE),
    )
    return [ReportRunRead.model_validate(item) for item in db.scalars(stmt).all()]


def list_reports(db: Session, current_user: CurrentUser) -> list[ReportRead]:
    if current_user.role == RoleCode.CLIENT.value:
        profile = db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == current_user.id)
        )
        if not profile:
            return []
        stmt = select(Report).where(Report.client_id == profile.client_id)
    else:
        stmt = select(Report).where(
            Report.organization_id == current_user.organization_id
        )
        stmt = limitar(stmt, current_user, Report.client_id)
    stmt = stmt.where(
        Report.organization_id == current_user.organization_id,
        Report.template_name.is_distinct_from(AUTO_TEMPLATE),
    )
    return [ReportRead.model_validate(item) for item in db.scalars(stmt).all()]


def create_report(db: Session, current_user: CurrentUser, payload: ReportCreate) -> ReportRead:
    if payload.organization_id != current_user.organization_id:
        raise HTTPException(status_code=403, detail="No tienes acceso a esa organización")
    if payload.template_name == AUTO_TEMPLATE:
        raise HTTPException(422, "Plantilla reservada para descargas")
    if payload.client_id is not None and not ve_cliente(db, current_user, payload.client_id):
        raise HTTPException(404, "Cliente fuera del alcance")
    report = Report(**{**payload.model_dump(), "created_by": current_user.id})
    db.add(report)
    db.commit()
    db.refresh(report)
    return ReportRead.model_validate(report)


def run_report(db: Session, current_user: CurrentUser, report_id: int) -> ReportRunRead:
    report = Repository(db).get_by_id(Report, report_id)
    if not report or report.template_name == AUTO_TEMPLATE:
        raise HTTPException(status_code=404, detail="Reporte no encontrado")
    if report.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Reporte no encontrado")
    run = ReportService(db).generate_report_run(report)
    return ReportRunRead.model_validate(run)
