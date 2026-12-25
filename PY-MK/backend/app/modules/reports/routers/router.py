"""Informes: el consolidado en Excel y PDF, los guardados y sus ejecuciones."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.common.accesos import require_capacidad
from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.reports.schemas import ReportCreate, ReportRead, ReportRunRead
from app.modules.reports.services import consolidated_service, report_service
from app.modules.reports.services.exports import last_exports

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get("/consolidated-xlsx")
def export_consolidated_xlsx(
    client_id: int,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    current_user: CurrentUser = Depends(require_capacidad("reports.export")),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    contenido, filename = consolidated_service.export_consolidated_xlsx(db, current_user, client_id, date_from, date_to)
    return StreamingResponse(
        contenido,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/consolidated-pdf")
def export_consolidated_pdf(
    client_id: int,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    current_user: CurrentUser = Depends(require_capacidad("reports.export")),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    contenido, filename = consolidated_service.export_consolidated_pdf(db, current_user, client_id, date_from, date_to)
    return StreamingResponse(
        contenido,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/runs", response_model=list[ReportRunRead])
def list_report_runs(
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ReportRunRead]:
    return report_service.list_report_runs(db, current_user)


@router.get("/last-exports")
def get_last_exports(
    client_id: int | None = Query(default=None, gt=0),
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    return last_exports(db, current_user, client_id)


@router.get("/", response_model=list[ReportRead])
def list_reports(
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ReportRead]:
    return report_service.list_reports(db, current_user)


@router.post("/", response_model=ReportRead, status_code=status.HTTP_201_CREATED)
def create_report(
    payload: ReportCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ReportRead:
    return report_service.create_report(db, current_user, payload)


@router.post("/{report_id}/run", response_model=ReportRunRead)
def run_report(
    report_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ReportRunRead:
    return report_service.run_report(db, current_user, report_id)
