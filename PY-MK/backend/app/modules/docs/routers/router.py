"""Tipos de documento, documentos de cada proyecto, sus archivos y versiones."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.docs.schemas import (
    DesdePlantillaIn,
    DocTypeCreate,
    DocTypeRead,
    DocTypeUpdate,
    ProjectDocClientDecision,
    ProjectDocCreate,
    ProjectDocRead,
    ProjectDocToggle,
    ProjectDocUpdate,
    ProjectDocVerify,
)
from app.modules.docs.schemas.project_doc import DocumentVersionRead, RestoreVersion
from app.modules.docs.services import doc_service as service

router = APIRouter(prefix="", tags=["docs"])


@router.get("/doc-types", response_model=list[DocTypeRead])
def list_doc_types(
    _: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocTypeRead]:
    return service.list_doc_types(db)


@router.post(
    "/doc-types", response_model=DocTypeRead, status_code=status.HTTP_201_CREATED
)
def create_doc_type(
    payload: DocTypeCreate,
    _: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> DocTypeRead:
    return service.create_doc_type(db, payload)


@router.put("/doc-types/{doc_type_id}", response_model=DocTypeRead)
def update_doc_type(
    doc_type_id: int,
    payload: DocTypeUpdate,
    _: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> DocTypeRead:
    return service.update_doc_type(db, doc_type_id, payload)


@router.get("/project-docs", response_model=list[ProjectDocRead])
def list_project_docs(
    project_id: int | None = Query(default=None),
    visibility: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProjectDocRead]:
    return service.list_project_docs(db, current_user, project_id, visibility, status_filter)


@router.post(
    "/project-docs", response_model=ProjectDocRead, status_code=status.HTTP_201_CREATED
)
def create_project_doc(
    payload: ProjectDocCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    return service.create_project_doc(db, current_user, payload)


@router.post("/project-docs/from-template", response_model=ProjectDocRead, status_code=status.HTTP_201_CREATED)
def create_from_template(
    payload: DesdePlantillaIn,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    """Crea el documento en borrador e interno. Publicarlo es otra acción, del equipo."""
    return service.create_from_template(db, current_user, payload)


@router.post("/project-docs/{doc_id}/file", response_model=ProjectDocRead)
async def upload_project_doc_file(
    doc_id: int,
    file: UploadFile = File(...),
    expected_version: int | None = Query(default=None, ge=1),
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    return await service.upload_project_doc_file(db, current_user, doc_id, file, expected_version)


@router.post("/project-docs/{doc_id}/client-decision", response_model=ProjectDocRead)
def decide_project_doc(
    doc_id: int,
    payload: ProjectDocClientDecision,
    current_user: CurrentUser = Depends(require_roles(RoleCode.CLIENT.value)),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    """C1: el cliente aprueba un entregable o pide cambios.

    Solo sobre documentos que ya puede ver (de su empresa, visibles para el
    cliente y no borradores); el resto es 404. Una aprobacion es definitiva
    hasta que el equipo sube una version nueva.
    """
    return service.decide_project_doc(db, current_user, doc_id, payload)


@router.get("/project-docs/{doc_id}/download")
def download_project_doc_file(
    doc_id: int,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    return service.download_project_doc_file(db, current_user, doc_id)


@router.put("/project-docs/{doc_id}", response_model=ProjectDocRead)
def update_project_doc(
    doc_id: int,
    payload: ProjectDocUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    return service.update_project_doc(db, current_user, doc_id, payload)


@router.post("/project-docs/{doc_id}/verify", response_model=ProjectDocRead)
def verify_project_doc(
    doc_id: int,
    payload: ProjectDocVerify,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    return service.verify_project_doc(db, current_user, doc_id, payload)


@router.post("/project-docs/{doc_id}/toggle", response_model=ProjectDocRead)
def toggle_project_doc(
    doc_id: int,
    payload: ProjectDocToggle,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    return service.toggle_project_doc(db, current_user, doc_id, payload)


@router.get("/project-docs/{doc_id}/versions", response_model=list[DocumentVersionRead])
def previous_versions(
    doc_id: int,
    current_user: CurrentUser = Depends(require_roles("super_admin", "admin")),
    db: Session = Depends(get_db),
):
    return service.previous_versions(db, current_user, doc_id)


@router.post("/project-docs/{doc_id}/versions/{version}/restore", response_model=ProjectDocRead)
def restore_version(
    doc_id: int,
    version: int,
    payload: RestoreVersion,
    current_user: CurrentUser = Depends(require_roles("super_admin", "admin")),
    db: Session = Depends(get_db),
):
    return service.restore_version(db, current_user, doc_id, version, payload)
