"""Reglas de Documentos: quién ve cada uno, publicación, decisión del cliente y versiones."""

from __future__ import annotations

import json

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.enlaces import enlace_web
from app.common.storage import DOCUMENT_TYPES, storage
from app.core.time_utils import utcnow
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
from app.db.models.project_member import ProjectMember
from app.modules.acceptance.acta import acta_vigente, tipo_de_acta
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.docs import history
from app.modules.docs.plantillas import (
    COMERCIALES,
    FaltaDato,
    TIPOS_COMERCIALES,
    TITULOS,
    crear_desde_plantilla,
)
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
from app.modules.docs.schemas.project_doc import RestoreVersion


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


def list_doc_types(db: Session) -> list[DocTypeRead]:
    return [
        DocTypeRead.model_validate(item) for item in db.scalars(select(DocType)).all()
    ]


def create_doc_type(db: Session, payload: DocTypeCreate) -> DocTypeRead:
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


def update_doc_type(db: Session, doc_type_id: int, payload: DocTypeUpdate) -> DocTypeRead:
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


def list_project_docs(
    db: Session,
    current_user: CurrentUser,
    project_id: int | None,
    visibility: str | None,
    status_filter: str | None,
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


def create_project_doc(
    db: Session,
    current_user: CurrentUser,
    payload: ProjectDocCreate,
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
        github_url=enlace_web(payload.github_url),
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


def create_from_template(
    db: Session,
    current_user: CurrentUser,
    payload: DesdePlantillaIn,
) -> ProjectDocRead:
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


async def upload_project_doc_file(
    db: Session,
    current_user: CurrentUser,
    doc_id: int,
    file: UploadFile,
    expected_version: int | None,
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


def decide_project_doc(
    db: Session,
    current_user: CurrentUser,
    doc_id: int,
    payload: ProjectDocClientDecision,
) -> ProjectDocRead:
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


def download_project_doc_file(db: Session, current_user: CurrentUser, doc_id: int) -> FileResponse:
    doc, project = _get_accessible_doc(db, doc_id, current_user)
    if not doc.file_url or not doc.file_key:
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    path = storage.resolve(doc.file_key)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    return FileResponse(path, media_type=doc.file_type, filename=doc.file_name)


def update_project_doc(
    db: Session,
    current_user: CurrentUser,
    doc_id: int,
    payload: ProjectDocUpdate,
) -> ProjectDocRead:
    doc, project = _get_accessible_doc(db, doc_id, current_user, write=True)
    history.check_version(doc, payload.expected_version)
    updates = payload.model_dump(exclude_unset=True, exclude={"expected_version"})
    if any(updates[k] is None for k in ("title", "enabled") if k in updates):
        raise HTTPException(422, "El título y el estado son obligatorios.")
    if "github_url" in updates:
        updates["github_url"] = enlace_web(updates["github_url"], doc.github_url)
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


def verify_project_doc(
    db: Session,
    current_user: CurrentUser,
    doc_id: int,
    payload: ProjectDocVerify,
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


def toggle_project_doc(
    db: Session,
    current_user: CurrentUser,
    doc_id: int,
    payload: ProjectDocToggle,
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


def previous_versions(db: Session, current_user: CurrentUser, doc_id: int):
    doc, project = _get_accessible_doc(db, doc_id, current_user)
    return db.scalars(select(ProjectDocVersion).where(
        ProjectDocVersion.document_id == doc.id,
        ProjectDocVersion.organization_id == project.organization_id,
    ).order_by(ProjectDocVersion.version.desc())).all()


def restore_version(
    db: Session,
    current_user: CurrentUser,
    doc_id: int,
    version: int,
    payload: RestoreVersion,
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
