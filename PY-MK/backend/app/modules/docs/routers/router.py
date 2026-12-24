import json
from typing import Literal

from app.core.time_utils import utcnow

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db
from app.common.storage import DOCUMENT_TYPES, storage
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.doc_type import DocType
from app.db.models.enums import (
    ClientStatus,
    DocScope,
    DocStatus,
    DocVisibility,
    RoleCode,
)
from app.db.models.project import Project
from app.db.models.project_doc import ProjectDoc, ProjectDocVersion
from app.modules.docs import history
from app.modules.docs.schemas.project_doc import DocumentVersionRead, RestoreVersion
from app.db.models.project_member import ProjectMember
from app.modules.acceptance.acta import acta_vigente, tipo_de_acta
from app.modules.audit.services.audit_service import AuditService
from app.modules.docs.plantillas import COMERCIALES, TIPOS_COMERCIALES, TITULOS, FaltaDato, crear_desde_plantilla
from app.modules.docs.schemas import (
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

router = APIRouter(prefix="", tags=["docs"])


def _get_client_profile(db: Session, user_id: int) -> ClientProfile | None:
    return db.scalar(select(ClientProfile).where(ClientProfile.user_id == user_id))


def _get_project_member(
    db: Session, project_id: int, user_id: int
) -> ProjectMember | None:
    return db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == user_id,
        )
    )


def _comercial(db: Session, doc_type_id: int) -> bool:
    """Lleva montos: es de los admins y, una vez publicado, del cliente."""
    return db.scalar(select(DocType.name).where(DocType.id == doc_type_id)) in TIPOS_COMERCIALES


def _get_accessible_doc(
    db: Session, doc_id: int, current_user: CurrentUser, *, write: bool = False, lock: bool = False
) -> tuple[ProjectDoc, Project]:
    stmt = (
        select(ProjectDoc, Project)
        .join(Project, Project.id == ProjectDoc.project_id)
        .where(ProjectDoc.id == doc_id)
    )
    if lock or write:
        stmt = stmt.with_for_update(of=ProjectDoc).execution_options(populate_existing=True)
    row = db.execute(stmt).one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    doc, project = row
    if project.organization_id != current_user.organization_id:
        raise HTTPException(404, "Documento no disponible")
    if current_user.role in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        if project.organization_id != current_user.organization_id:
            raise HTTPException(status_code=404, detail="Documento no encontrado")
    elif current_user.role == RoleCode.COLLABORATOR.value:
        member = _get_project_member(db, project.id, current_user.id)
        if not member or (write and not member.can_publish_docs) or _comercial(db, doc.doc_type_id):
            raise HTTPException(status_code=404, detail="Documento no encontrado")
    else:
        profile = _get_client_profile(db, current_user.id)
        if (
            write
            or not profile
            or project.client_id != profile.client_id
            or not doc.enabled
            or doc.visibility != DocVisibility.CLIENT
            or doc.status == DocStatus.DRAFT
        ):
            raise HTTPException(status_code=404, detail="Documento no encontrado")
    return doc, project


@router.get("/doc-types", response_model=list[DocTypeRead])
def list_doc_types(
    _: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocTypeRead]:
    return [
        DocTypeRead.model_validate(item) for item in db.scalars(select(DocType)).all()
    ]


@router.post(
    "/doc-types", response_model=DocTypeRead, status_code=status.HTTP_201_CREATED
)
def create_doc_type(
    payload: DocTypeCreate,
    _: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> DocTypeRead:
    existing = db.scalar(select(DocType).where(DocType.name == payload.name))
    if existing:
        return DocTypeRead.model_validate(existing)
    try:
        scope_value = DocScope(payload.scope)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Alcance no válido") from exc

    doc_type = DocType(
        name=payload.name, scope=scope_value, is_active=payload.is_active
    )
    db.add(doc_type)
    db.commit()
    db.refresh(doc_type)
    return DocTypeRead.model_validate(doc_type)


@router.put("/doc-types/{doc_type_id}", response_model=DocTypeRead)
def update_doc_type(
    doc_type_id: int,
    payload: DocTypeUpdate,
    _: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> DocTypeRead:
    doc_type = db.scalar(select(DocType).where(DocType.id == doc_type_id))
    if not doc_type:
        raise HTTPException(status_code=404, detail="Tipo de documento no encontrado")
    updates = payload.model_dump(exclude_unset=True)
    # Del nombre depende quién ve estos documentos.
    if doc_type.name in TIPOS_COMERCIALES and updates.get("name", doc_type.name) != doc_type.name:
        raise HTTPException(status_code=409, detail="Este tipo de documento no se puede renombrar.")
    if "scope" in updates:
        try:
            updates["scope"] = DocScope(updates["scope"])
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Alcance no válido") from exc
    for field, value in updates.items():
        setattr(doc_type, field, value)
    db.add(doc_type)
    db.commit()
    db.refresh(doc_type)
    return DocTypeRead.model_validate(doc_type)


@router.get("/project-docs", response_model=list[ProjectDocRead])
def list_project_docs(
    project_id: int | None = Query(default=None),
    visibility: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProjectDocRead]:
    stmt = select(ProjectDoc).join(Project, Project.id == ProjectDoc.project_id).where(
        Project.organization_id == current_user.organization_id
    )
    if project_id:
        stmt = stmt.where(Project.id == project_id)

    if current_user.role in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        stmt = stmt.where(Project.organization_id == current_user.organization_id)
    elif current_user.role == RoleCode.COLLABORATOR.value:
        stmt = stmt.join(ProjectMember, ProjectMember.project_id == Project.id).where(
            ProjectMember.user_id == current_user.id,
            ProjectDoc.doc_type_id.not_in(select(DocType.id).where(DocType.name.in_(TIPOS_COMERCIALES))),
        )
    else:
        profile = _get_client_profile(db, current_user.id)
        if not profile:
            return []
        stmt = stmt.join(Client, Client.id == Project.client_id).where(
            Project.client_id == profile.client_id,
            Client.commercial_status == ClientStatus.ACTIVE,
            ProjectDoc.enabled == True,
            ProjectDoc.visibility == DocVisibility.CLIENT,
            ProjectDoc.status != DocStatus.DRAFT,
        )

    if visibility:
        try:
            visibility_value = DocVisibility(visibility)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Visibilidad no válida") from exc
        stmt = stmt.where(ProjectDoc.visibility == visibility_value)

    if status_filter:
        try:
            status_value = DocStatus(status_filter)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Estado no válido") from exc
        stmt = stmt.where(ProjectDoc.status == status_value)

    return [history.present(item, current_user) for item in db.scalars(stmt).all()]


@router.post(
    "/project-docs", response_model=ProjectDocRead, status_code=status.HTTP_201_CREATED
)
def create_project_doc(
    payload: ProjectDocCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    project = db.scalar(select(Project).where(Project.id == payload.project_id))
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    if current_user.role in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        if project.organization_id != current_user.organization_id:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    else:
        member = _get_project_member(db, payload.project_id, current_user.id)
        if not member or not member.can_publish_docs:
            raise HTTPException(status_code=403, detail="No tienes permiso para esto")

    doc_type = db.scalar(select(DocType).where(DocType.id == payload.doc_type_id))
    if not doc_type:
        raise HTTPException(status_code=404, detail="Tipo de documento no encontrado")
    if doc_type.name in TIPOS_COMERCIALES and current_user.role == RoleCode.COLLABORATOR.value:
        raise HTTPException(status_code=403, detail="No tienes permiso para esto")

    try:
        visibility_value = DocVisibility(payload.visibility)
        status_value = DocStatus(payload.status)
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail="Visibilidad o estado no válido"
        ) from exc

    doc = ProjectDoc(
        project_id=payload.project_id,
        doc_type_id=payload.doc_type_id,
        title=payload.title,
        expires_on=payload.expires_on,
        summary=payload.summary,
        github_url=payload.github_url,
        preview_md=payload.preview_md,
        visibility=visibility_value,
        status=status_value,
        enabled=payload.enabled,
        created_by=current_user.id,
        updated_by=current_user.id,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    AuditService(db).record(
        project.organization_id,
        "project_doc.created",
        "project_docs",
        str(doc.id),
        current_user.id,
        metadata_json=json.dumps(
            {"project_id": doc.project_id, "doc_type_id": doc.doc_type_id, "version": doc.version},
            ensure_ascii=True,
        ),
    )
    return history.present(doc, current_user)


class DesdePlantillaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: int
    template: Literal["propuesta", "alcance", "acta_inicio", "cotizacion"]


@router.post("/project-docs/from-template", response_model=ProjectDocRead, status_code=status.HTTP_201_CREATED)
def create_from_template(
    payload: DesdePlantillaIn,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    """Crea el documento en borrador e interno. Publicarlo es otra acción, del equipo."""
    # Bloquea el proyecto: dos personas a la vez no crean dos.
    project = db.scalar(select(Project).where(
        Project.id == payload.project_id, Project.organization_id == current_user.organization_id
    ).with_for_update())
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    if current_user.role == RoleCode.COLLABORATOR.value:
        member = _get_project_member(db, project.id, current_user.id)
        if not member:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado")
        if not member.can_publish_docs or payload.template in COMERCIALES:
            raise HTTPException(status_code=403, detail="No tienes permiso para esto")
    doc_type = tipo_de_acta(db, TITULOS[payload.template])
    if acta_vigente(db, project.id, doc_type.id) is not None:
        raise HTTPException(
            status_code=409,
            detail="Este proyecto ya tiene ese documento. Edítalo o deshabilítalo para preparar otro.",
        )
    try:
        doc = crear_desde_plantilla(db, project, payload.template, doc_type.id, current_user.id)
    except FaltaDato as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    AuditService(db).record(
        project.organization_id,
        "project_doc.generated",
        "project_docs",
        str(doc.id),
        current_user.id,
        metadata_json=json.dumps({"project_id": project.id, "template": payload.template}),
    )
    db.refresh(doc)
    return history.present(doc, current_user)


@router.post("/project-docs/{doc_id}/file", response_model=ProjectDocRead)
async def upload_project_doc_file(
    doc_id: int,
    file: UploadFile = File(...),
    expected_version: int | None = Query(default=None, ge=1),
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    doc, project = _get_accessible_doc(db, doc_id, current_user, write=True)
    history.check_version(doc, expected_version)
    saved = await storage.save(
        file, f"organizations/{project.organization_id}/documents", DOCUMENT_TYPES
    )
    history.advance(db, doc, project.organization_id)
    doc.file_url = f"/api/v1/project-docs/{doc.id}/download"
    doc.file_key = saved.key
    doc.file_name = saved.original_name
    doc.file_type = saved.content_type
    doc.file_size = saved.size
    doc.updated_by = current_user.id
    AuditService(db).record(
        project.organization_id,
        "project_doc.file_uploaded",
        "project_docs",
        str(doc.id),
        current_user.id,
        metadata_json=json.dumps({"project_id": project.id, "version": doc.version}),
    )
    return history.present(doc, current_user)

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
    doc, project = _get_accessible_doc(db, doc_id, current_user, lock=True)
    history.check_version(doc, payload.expected_version)
    if history.expired(doc):
        raise HTTPException(409, "El documento venció. Solicita una versión vigente.")
    if doc.client_decision == "approved":
        raise HTTPException(status_code=409, detail="Este documento ya está aprobado.")

    doc.client_decision = payload.decision
    doc.client_decision_note = payload.note
    doc.client_decision_by = current_user.id
    doc.client_decision_at = utcnow()
    AuditService(db).record(
        project.organization_id,
        "project_doc.client_approved" if payload.decision == "approved" else "project_doc.client_changes_requested",
        "project_docs",
        str(doc.id),
        current_user.id,
        metadata_json=json.dumps({"project_id": project.id, "version": doc.version}, ensure_ascii=True),
    )
    return history.present(doc, current_user)


@router.get("/project-docs/{doc_id}/download")
def download_project_doc_file(
    doc_id: int,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    doc, project = _get_accessible_doc(db, doc_id, current_user)
    if not doc.file_url or not doc.file_key:
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    path = storage.resolve(doc.file_key)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    return FileResponse(path, media_type=doc.file_type, filename=doc.file_name)


@router.put("/project-docs/{doc_id}", response_model=ProjectDocRead)
def update_project_doc(
    doc_id: int,
    payload: ProjectDocUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    doc, project = _get_accessible_doc(db, doc_id, current_user, write=True)
    history.check_version(doc, payload.expected_version)
    updates = payload.model_dump(exclude_unset=True, exclude={"expected_version"})
    if any(updates[k] is None for k in ("title", "enabled") if k in updates):
        raise HTTPException(422, "El título y el estado son obligatorios.")
    if any(k in history.CONTENT and getattr(doc, k) != v for k, v in updates.items()):
        history.advance(db, doc, project.organization_id)
    if "visibility" in updates:
        try:
            updates["visibility"] = DocVisibility(updates["visibility"])
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Visibilidad no válida") from exc
    if "status" in updates:
        try:
            updates["status"] = DocStatus(updates["status"])
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Estado no válido") from exc

    for field, value in updates.items():
        setattr(doc, field, value)
    doc.updated_by = current_user.id
    db.add(doc)
    AuditService(db).record(
        project.organization_id,
        "project_doc.updated",
        "project_docs",
        str(doc.id),
        current_user.id,
        metadata_json=json.dumps(
            {"project_id": doc.project_id, "doc_type_id": doc.doc_type_id, "version": doc.version},
            ensure_ascii=True,
        ),
    )
    return history.present(doc, current_user)


@router.post("/project-docs/{doc_id}/verify", response_model=ProjectDocRead)
def verify_project_doc(
    doc_id: int,
    payload: ProjectDocVerify,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    doc, project = _get_accessible_doc(db, doc_id, current_user, write=True)
    if history.expired(doc):
        raise HTTPException(409, "No se puede verificar un documento vencido.")
    if payload.status is not None:
        try:
            doc.status = DocStatus(payload.status)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Estado no válido") from exc
    if payload.enabled is not None:
        doc.enabled = payload.enabled

    doc.verified_by = current_user.id
    doc.verified_at = utcnow()
    db.add(doc)
    db.commit()
    db.refresh(doc)

    AuditService(db).record(
        project.organization_id,
        "project_doc.verified",
        "project_docs",
        str(doc.id),
        current_user.id,
        metadata_json=json.dumps(
            {
                "project_id": doc.project_id,
                "doc_type_id": doc.doc_type_id,
                "enabled": doc.enabled,
                "status": doc.status.value,
            },
            ensure_ascii=True,
        ),
    )
    return history.present(doc, current_user)


@router.post("/project-docs/{doc_id}/toggle", response_model=ProjectDocRead)
def toggle_project_doc(
    doc_id: int,
    payload: ProjectDocToggle,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocRead:
    doc = db.scalar(select(ProjectDoc).where(ProjectDoc.id == doc_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    if current_user.role in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        project = db.scalar(select(Project).where(Project.id == doc.project_id))
        if not project or project.organization_id != current_user.organization_id:
            raise HTTPException(status_code=404, detail="Documento no encontrado")
    else:
        member = _get_project_member(db, doc.project_id, current_user.id)
        if not member or not member.can_publish_docs:
            raise HTTPException(status_code=403, detail="No tienes permiso para esto")
        if _comercial(db, doc.doc_type_id):
            raise HTTPException(status_code=404, detail="Documento no encontrado")

    doc.enabled = payload.enabled
    doc.updated_by = current_user.id
    db.add(doc)
    db.commit()
    db.refresh(doc)

    AuditService(db).record(
        project.organization_id,
        "project_doc.toggled",
        "project_docs",
        str(doc.id),
        current_user.id,
        metadata_json=json.dumps(
            {"project_id": doc.project_id, "enabled": doc.enabled},
            ensure_ascii=True,
        ),
    )
    return history.present(doc, current_user)


@router.get("/project-docs/{doc_id}/versions", response_model=list[DocumentVersionRead])
def previous_versions(
    doc_id: int,
    current_user: CurrentUser = Depends(require_roles("super_admin", "admin")),
    db: Session = Depends(get_db),
):
    doc, project = _get_accessible_doc(db, doc_id, current_user)
    return db.scalars(select(ProjectDocVersion).where(
        ProjectDocVersion.document_id == doc.id,
        ProjectDocVersion.organization_id == project.organization_id,
    ).order_by(ProjectDocVersion.version.desc())).all()


@router.post("/project-docs/{doc_id}/versions/{version}/restore", response_model=ProjectDocRead)
def restore_version(
    doc_id: int,
    version: int,
    payload: RestoreVersion,
    current_user: CurrentUser = Depends(require_roles("super_admin", "admin")),
    db: Session = Depends(get_db),
):
    doc, project = _get_accessible_doc(db, doc_id, current_user, write=True)
    history.check_version(doc, payload.expected_version)
    saved = db.scalar(select(ProjectDocVersion).where(
        ProjectDocVersion.document_id == doc.id, ProjectDocVersion.organization_id == project.organization_id,
        ProjectDocVersion.version == version,
    ))
    if not saved:
        raise HTTPException(404, "Versión no disponible")
    if saved.file_key and not storage.resolve(saved.file_key).is_file():
        raise HTTPException(409, "El archivo de esa versión ya no está disponible.")
    history.advance(db, doc, project.organization_id)
    for key in history.CONTENT:
        setattr(doc, key, getattr(saved, key))
    doc.status = DocStatus.DRAFT
    doc.visibility = DocVisibility.INTERNAL
    doc.updated_by = current_user.id
    AuditService(db).record(
        project.organization_id, "project_doc.restored", "project_docs", str(doc.id), current_user.id,
        metadata_json=json.dumps({"project_id": project.id, "restored_from": version, "version": doc.version}),
    )
    return history.present(doc, current_user)
