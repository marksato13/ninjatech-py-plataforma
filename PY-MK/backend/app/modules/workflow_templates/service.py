"""Reglas de las plantillas de flujo: borrador, publicación, versiones y retiro."""

from __future__ import annotations

import json
from dataclasses import asdict

from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models.service import Service
from app.db.models.workflow_template import WorkflowTemplateStep, WorkflowTemplateVersion
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.workflow_templates.schemas import (
    PasoIn,
    PasoOut,
    PlantillaDatos,
    PlantillaIn,
    PlantillaOut,
    StackOut,
)
from app.plantillas.catalogo import FLUJOS, STACKS


def _salidas(db: Session, versiones) -> list[PlantillaOut]:
    pasos: dict[int, list[PasoOut]] = {v.id: [] for v in versiones}
    for p in db.scalars(select(WorkflowTemplateStep).where(WorkflowTemplateStep.template_version_id.in_(pasos))
                        .order_by(WorkflowTemplateStep.position, WorkflowTemplateStep.id)):
        pasos[p.template_version_id].append(PasoOut.model_validate(p))
    campos = [c for c in PlantillaOut.model_fields if c != "steps"]
    return [PlantillaOut(**{c: getattr(v, c) for c in campos}, steps=pasos[v.id]) for v in versiones]


def _version(db: Session, user: CurrentUser, version_id: int) -> WorkflowTemplateVersion:
    v = db.scalar(select(WorkflowTemplateVersion).where(
        WorkflowTemplateVersion.id == version_id, WorkflowTemplateVersion.organization_id == user.organization_id
    ).with_for_update().execution_options(populate_existing=True))
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Plantilla no encontrada")
    return v


def _borrador(v: WorkflowTemplateVersion) -> None:
    if v.status != "draft":
        raise HTTPException(status.HTTP_409_CONFLICT, "Solo se cambia un borrador. Abre la versión siguiente.")


def _servicio(db: Session, user: CurrentUser, service_id: int | None) -> None:
    if service_id is not None and db.scalar(select(Service.id).where(
            Service.id == service_id, Service.organization_id == user.organization_id
    ).with_for_update(read=True, key_share=True)) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Servicio no encontrado")


def _poner_pasos(db: Session, v: WorkflowTemplateVersion, pasos: list[PasoIn]) -> None:
    db.add_all([WorkflowTemplateStep(organization_id=v.organization_id, template_version_id=v.id, position=n,
                                     **p.model_dump(include=set(PasoIn.model_fields)))
                for n, p in enumerate(pasos, 1)])
    db.flush()


def _auditar(db: Session, user: CurrentUser, v_id: int, accion: str, datos: dict) -> None:
    """record() hace el commit: el cambio y su auditoría se guardan juntos. La respuesta se arma antes."""
    AuditService(db).record(user.organization_id, f"workflow_template.{accion}", "workflow_template_versions", str(v_id),
                            user.id, metadata_json=json.dumps(datos))


def _ids(v: WorkflowTemplateVersion) -> dict:
    return {"code": v.code, "version": v.version}


def _guardar_nueva(db: Session, v: WorkflowTemplateVersion, pasos: list[PasoIn], repetida: str) -> None:
    db.add(v)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, repetida) from None
    _poner_pasos(db, v, pasos)


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def listar(db: Session, user: CurrentUser) -> list[PlantillaOut]:
    return _salidas(db, db.scalars(select(WorkflowTemplateVersion).where(
        WorkflowTemplateVersion.organization_id == user.organization_id
    ).order_by(WorkflowTemplateVersion.code, WorkflowTemplateVersion.version.desc())).all())


def listar_stacks() -> list[StackOut]:
    return [StackOut(**asdict(s)) for s in STACKS]


def traer_catalogo(db: Session, user: CurrentUser) -> list[PlantillaOut]:
    hay = set(db.scalars(select(WorkflowTemplateVersion.code).where(
        WorkflowTemplateVersion.organization_id == user.organization_id)))
    nuevos = [f for f in FLUJOS if f.code not in hay]
    for f in nuevos:
        v = WorkflowTemplateVersion(organization_id=user.organization_id, code=f.code, version=1, name=f.name,
                                    summary=f.summary, formality=f.formality, status="draft")
        _guardar_nueva(db, v, [PasoIn.model_validate(p) for p in f.steps], "Otra persona lo está trayendo ahora mismo")
    todas = listar(db, user)
    if nuevos:
        _auditar(db, user, 0, "catalog_imported", {"codes": [f.code for f in nuevos]})
    return todas


def crear(db: Session, user: CurrentUser, payload: PlantillaIn) -> PlantillaOut:
    _servicio(db, user, payload.service_id)
    v = WorkflowTemplateVersion(organization_id=user.organization_id, version=1, status="draft",
                                **payload.model_dump(exclude={"steps"}))
    _guardar_nueva(db, v, payload.steps, "Ese código ya existe")
    salida = _salidas(db, [v])[0]
    _auditar(db, user, v.id, "created", _ids(v))
    return salida


def editar(db: Session, user: CurrentUser, version_id: int, payload: PlantillaDatos) -> PlantillaOut:
    v = _version(db, user, version_id)
    _borrador(v)
    _servicio(db, user, payload.service_id)
    for campo, valor in payload.model_dump(exclude={"steps"}).items():
        setattr(v, campo, valor)
    db.execute(delete(WorkflowTemplateStep).where(WorkflowTemplateStep.template_version_id == v.id))
    _poner_pasos(db, v, payload.steps)
    salida = _salidas(db, [v])[0]
    _auditar(db, user, v.id, "updated", {**_ids(v), "steps": len(payload.steps)})
    return salida


def siguiente(db: Session, user: CurrentUser, version_id: int) -> PlantillaOut:
    v = _version(db, user, version_id)
    todas = db.scalars(select(WorkflowTemplateVersion).where(
        WorkflowTemplateVersion.organization_id == user.organization_id, WorkflowTemplateVersion.code == v.code)).all()
    if any(x.status == "draft" for x in todas):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya hay un borrador de este procedimiento")
    nueva = WorkflowTemplateVersion(
        organization_id=v.organization_id, service_id=v.service_id, code=v.code, version=max(x.version for x in todas) + 1,
        name=v.name, summary=v.summary, formality=v.formality, status="draft")
    pasos = [PasoIn(**p.model_dump(include=set(PasoIn.model_fields))) for p in _salidas(db, [v])[0].steps]
    _guardar_nueva(db, nueva, pasos, "Ya hay un borrador de este procedimiento")
    salida = _salidas(db, [nueva])[0]
    _auditar(db, user, nueva.id, "version_opened", _ids(nueva))
    return salida


def publicar(db: Session, user: CurrentUser, version_id: int) -> PlantillaOut:
    v = _version(db, user, version_id)
    _borrador(v)
    if db.scalar(select(WorkflowTemplateStep.id).where(
            WorkflowTemplateStep.template_version_id == v.id, WorkflowTemplateStep.required.is_(True)).limit(1)) is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Añade al menos un paso obligatorio antes de publicar")
    for otra in db.scalars(select(WorkflowTemplateVersion).where(
            WorkflowTemplateVersion.organization_id == v.organization_id, WorkflowTemplateVersion.code == v.code,
            WorkflowTemplateVersion.status == "published")).all():
        otra.status = "retired"
    v.status = "published"
    db.flush()
    salida = _salidas(db, [v])[0]
    _auditar(db, user, v.id, "published", _ids(v))
    return salida


def retirar(db: Session, user: CurrentUser, version_id: int) -> PlantillaOut:
    v = _version(db, user, version_id)
    if v.status != "published":
        raise HTTPException(status.HTTP_409_CONFLICT, "Solo se retira una versión publicada")
    v.status = "retired"
    db.flush()
    salida = _salidas(db, [v])[0]
    _auditar(db, user, v.id, "retired", _ids(v))
    return salida


def quitar(db: Session, user: CurrentUser, version_id: int) -> None:
    v = _version(db, user, version_id)
    _borrador(v)
    datos = _ids(v)
    db.execute(delete(WorkflowTemplateStep).where(WorkflowTemplateStep.template_version_id == v.id))
    db.delete(v)
    db.flush()
    _auditar(db, user, version_id, "deleted", datos)
