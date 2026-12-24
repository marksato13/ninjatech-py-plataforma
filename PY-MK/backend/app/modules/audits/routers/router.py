import io

from fastapi import APIRouter, Depends, status
from fastapi.responses import StreamingResponse

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.nombre_archivo import nombre_archivo
from app.db.models.client import Client
from app.db.models.enums import RoleCode
from app.db.models.user import User
from app.modules.audits.schemas import (
    AuditCreate,
    AuditRead,
    AuditUpdate,
    CobitObjectiveRead,
    ProgramItemCreate,
    ProgramItemUpdate,
    ProgramSummary,
)
from app.modules.audits.services.audit_pdf import generate_audit_plan_pdf
from app.modules.audits.services.audit_service import AuditManagementService
from app.modules.audits.services.program_service import AuditProgramService, catalogo
from sqlalchemy.orm import Session

router = APIRouter(prefix="/audits", tags=["audits"])

_READ_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
_WRITE_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("/", response_model=list[AuditRead])
def list_audits(
    client_id: int | None = None,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> list[AuditRead]:
    return AuditManagementService(db, current_user).list(client_id)


@router.get("/cobit-objectives", response_model=list[CobitObjectiveRead])
def list_cobit_objectives(
    _: CurrentUser = Depends(require_roles(*_READ_ROLES)),
) -> list[CobitObjectiveRead]:
    """26-P2: los 40 objetivos de gobierno y gestión de COBIT 2019."""
    return catalogo()


@router.post("/", response_model=AuditRead, status_code=status.HTTP_201_CREATED)
def create_audit(
    payload: AuditCreate,
    current_user: CurrentUser = Depends(require_roles(*_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> AuditRead:
    return AuditManagementService(db, current_user).create(payload)


@router.put("/{audit_id}", response_model=AuditRead)
def update_audit(
    audit_id: int,
    payload: AuditUpdate,
    current_user: CurrentUser = Depends(require_roles(*_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> AuditRead:
    return AuditManagementService(db, current_user).update(audit_id, payload)


@router.get("/{audit_id}/plan-pdf")
def export_audit_plan_pdf(
    audit_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    service = AuditManagementService(db, current_user)
    audit = service.get(audit_id)
    client = db.get(Client, audit.client_id)
    auditor = db.get(User, audit.lead_auditor_id)

    pdf_bytes = generate_audit_plan_pdf(audit, client, auditor)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="plan_{nombre_archivo(audit.code)}.pdf"'},
    )


# --- 26-P2 · programa de trabajo -------------------------------------------
# Los permisos finos (quién arma el programa y quién registra resultados)
# viven en AuditProgramService.


@router.get("/{audit_id}/program", response_model=ProgramSummary)
def read_program(
    audit_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> ProgramSummary:
    return AuditProgramService(db, current_user).resumen(audit_id)


@router.post("/{audit_id}/program", response_model=ProgramSummary, status_code=status.HTTP_201_CREATED)
def add_program_item(
    audit_id: int,
    payload: ProgramItemCreate,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> ProgramSummary:
    return AuditProgramService(db, current_user).agregar(audit_id, payload)


@router.patch("/{audit_id}/program/{item_id}", response_model=ProgramSummary)
def update_program_item(
    audit_id: int,
    item_id: int,
    payload: ProgramItemUpdate,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> ProgramSummary:
    return AuditProgramService(db, current_user).actualizar(audit_id, item_id, payload)


@router.delete("/{audit_id}/program/{item_id}", response_model=ProgramSummary)
def remove_program_item(
    audit_id: int,
    item_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> ProgramSummary:
    return AuditProgramService(db, current_user).quitar(audit_id, item_id)
