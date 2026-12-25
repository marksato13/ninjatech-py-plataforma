"""Reglas de los casos de aceptación: quién los ve, quién decide y cuándo sale el acta."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.common.acceso_proyecto import proyecto_visible
from app.core.time_utils import utcnow
from app.db.models.acceptance_case import AcceptanceCase, AcceptanceCaseRequirement
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.requirement_version import RequirementItem, RequirementVersion
from app.modules.acceptance.acta import acta_vigente, crear_acta, tipo_de_acta
from app.modules.acceptance.schemas import (
    CasoClienteOut,
    CasoEquipoOut,
    CasoIn,
    CasoUpdate,
    CoberturaItemOut,
    CoberturaOut,
    DecisionIn,
    RequisitosDelCasoIn,
    ResumenOut,
    VistaClienteOut,
    VistaEquipoOut,
)
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.docs.schemas import ProjectDocRead

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
_COLAB = RoleCode.COLLABORATOR.value
_CLIENTE = RoleCode.CLIENT.value
_CAMPOS_DE_PRUEBA = ("title", "steps", "expected")


# --------------------------------------------------------------------------
# Acceso
# --------------------------------------------------------------------------

_NADA_CASO = HTTPException(status.HTTP_404_NOT_FOUND, "Caso de aceptación no encontrado")


def _caso(db: Session, user: CurrentUser, case_id: int) -> tuple[AcceptanceCase, Project]:
    c = db.get(AcceptanceCase, case_id)
    if c is None or c.organization_id != user.organization_id:
        raise _NADA_CASO
    try:
        p = proyecto_visible(db, user, c.project_id)
    except HTTPException as exc:
        if exc.status_code == status.HTTP_404_NOT_FOUND:
            raise _NADA_CASO from None
        raise
    return c, p


def _equipo(user: CurrentUser) -> bool:
    return user.role in _ADMINS or user.role == _COLAB


# --------------------------------------------------------------------------
# Vista
# --------------------------------------------------------------------------


def _codigos_por_caso(db: Session, p: Project) -> dict[int, list[str]]:
    filas = db.execute(
        select(AcceptanceCaseRequirement.case_id, AcceptanceCaseRequirement.requirement_code)
        .join(AcceptanceCase, AcceptanceCase.id == AcceptanceCaseRequirement.case_id)
        .where(AcceptanceCase.project_id == p.id).order_by(AcceptanceCaseRequirement.requirement_code)
    ).all()
    salida: dict[int, list[str]] = {}
    for caso, codigo in filas:
        salida.setdefault(caso, []).append(codigo)
    return salida


def _vista(db: Session, user: CurrentUser, p: Project) -> VistaClienteOut | VistaEquipoOut:
    casos = db.scalars(
        select(AcceptanceCase).where(AcceptanceCase.project_id == p.id)
        .order_by(AcceptanceCase.position, AcceptanceCase.id)
    ).all()
    cuenta = {"pendiente": 0, "aprobado": 0, "observado": 0}
    for c in casos:
        cuenta[c.status] = cuenta.get(c.status, 0) + 1
    resumen = ResumenOut(total=len(casos), **cuenta,
                         ready_for_signoff=bool(casos) and cuenta["aprobado"] == len(casos))
    comun = {"project_id": p.id, "summary": resumen}
    if _equipo(user):
        codigos = _codigos_por_caso(db, p)
        return VistaEquipoOut(**comun, can_manage=True, can_decide=False, cases=[
            CasoEquipoOut.model_validate(c, from_attributes=True).model_copy(
                update={"requirement_codes": codigos.get(c.id, [])}) for c in casos])
    return VistaClienteOut(**comun, can_manage=False, can_decide=True,
                           cases=[CasoClienteOut.model_validate(c, from_attributes=True) for c in casos])


def _auditar(db: Session, user: CurrentUser, c: AcceptanceCase, accion: str, extra: dict | None = None) -> None:
    datos = {"project_id": c.project_id, "status": c.status, "title": c.title}
    datos.update(extra or {})
    AuditService(db).record(
        organization_id=c.organization_id, action=accion, entity_type="acceptance_case",
        entity_id=str(c.id), user_id=user.id, metadata_json=json.dumps(datos, ensure_ascii=False),
    )


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def ver_casos(db: Session, user: CurrentUser, project_id: int) -> VistaEquipoOut | VistaClienteOut:
    return _vista(db, user, proyecto_visible(db, user, project_id))


def crear_caso(db: Session, user: CurrentUser, project_id: int, payload: CasoIn) -> VistaEquipoOut:
    p = proyecto_visible(db, user, project_id)
    if not _equipo(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    posicion = payload.position
    if posicion is None:
        ultima = db.scalar(select(func.max(AcceptanceCase.position)).where(AcceptanceCase.project_id == p.id))
        posicion = (ultima or 0) + 1
    c = AcceptanceCase(
        organization_id=p.organization_id, project_id=p.id, position=posicion,
        title=payload.title, steps=payload.steps, expected=payload.expected,
        status="pendiente", created_by=user.id,
    )
    db.add(c)
    db.flush()
    _auditar(db, user, c, "acceptance_case.created")
    db.commit()
    return _vista(db, user, p)


def ver_cobertura(db: Session, user: CurrentUser, project_id: int) -> CoberturaOut:
    p = proyecto_visible(db, user, project_id)
    if not _equipo(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    versiones = db.scalars(select(RequirementVersion).where(RequirementVersion.project_id == p.id)
                           .order_by(RequirementVersion.number.desc())).all()
    v = next((x for x in versiones if x.status == "aprobado"), versiones[0] if versiones else None)
    if v is None:
        return CoberturaOut(version_number=None, version_status=None, uncovered=0, items=[])
    casos: dict[str, list[int]] = {}
    for caso, codigos in sorted(_codigos_por_caso(db, p).items()):
        for codigo in codigos:
            casos.setdefault(codigo, []).append(caso)
    # «Fuera de alcance» no se prueba.
    filas = db.scalars(select(RequirementItem).where(RequirementItem.version_id == v.id, RequirementItem.kind != "fuera")
                       .order_by(RequirementItem.position, RequirementItem.id)).all()
    items = [CoberturaItemOut(code=i.code, title=i.title, kind=i.kind, priority=i.priority,
                              case_ids=casos.get(i.code, [])) for i in filas]
    return CoberturaOut(version_number=v.number, version_status=v.status,
                        uncovered=sum(not i.case_ids for i in items), items=items)


def enlazar_requisitos(db: Session, user: CurrentUser, case_id: int, payload: RequisitosDelCasoIn) -> VistaEquipoOut:
    c, p = _caso(db, user, case_id)
    if not _equipo(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    pedidos = set(payload.codes)
    existen = set(db.scalars(
        select(RequirementItem.code).join(RequirementVersion, RequirementVersion.id == RequirementItem.version_id)
        .where(RequirementVersion.project_id == p.id, RequirementItem.kind != "fuera")
    ))
    if pedidos - existen:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Requisito no encontrado")
    # Dos personas a la vez: la segunda espera y su lista sustituye a la primera.
    db.execute(select(AcceptanceCase.id).where(AcceptanceCase.id == c.id).with_for_update())
    db.execute(delete(AcceptanceCaseRequirement).where(AcceptanceCaseRequirement.case_id == c.id))
    db.add_all([AcceptanceCaseRequirement(organization_id=c.organization_id, case_id=c.id, requirement_code=x)
                for x in sorted(pedidos)])
    db.flush()
    _auditar(db, user, c, "acceptance_case.requirements_updated", {"codes": sorted(pedidos)})
    return _vista(db, user, p)


def preparar_acta(db: Session, user: CurrentUser, project_id: int) -> ProjectDocRead:
    p = proyecto_visible(db, user, project_id)
    publica = user.role in _ADMINS or (user.role == _COLAB and db.scalar(
        select(ProjectMember.id).where(ProjectMember.project_id == p.id, ProjectMember.user_id == user.id,
                                       ProjectMember.can_publish_docs.is_(True))) is not None)
    if not publica:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    # Dos personas a la vez: la segunda espera aquí y encuentra el acta de la primera.
    db.execute(select(Project.id).where(Project.id == p.id).with_for_update())
    casos = list(db.scalars(
        select(AcceptanceCase).where(AcceptanceCase.project_id == p.id)
        .order_by(AcceptanceCase.position, AcceptanceCase.id)
    ))
    if not casos or any(c.status != "aprobado" for c in casos):
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "El acta se prepara cuando el cliente aprobó todos los casos.")
    tipo = tipo_de_acta(db)
    if acta_vigente(db, p.id, tipo.id) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "Este proyecto ya tiene un acta. Edítala en Documentos o deshabilítala para preparar otra.")
    doc = crear_acta(db, p, casos, tipo, user.id)
    AuditService(db).record(
        organization_id=p.organization_id, action="project_doc.acta_generated", entity_type="project_docs",
        entity_id=str(doc.id), user_id=user.id,
        metadata_json=json.dumps({"project_id": p.id, "cases": [c.id for c in casos]}),
    )
    db.refresh(doc)
    return ProjectDocRead.model_validate(doc)


def editar_caso(db: Session, user: CurrentUser, case_id: int, payload: CasoUpdate) -> VistaEquipoOut:
    c, p = _caso(db, user, case_id)
    if not _equipo(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    cambios = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    cambia_la_prueba = any(k in _CAMPOS_DE_PRUEBA and getattr(c, k) != v for k, v in cambios.items())
    if c.status == "aprobado" and cambia_la_prueba:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "Un caso aprobado es evidencia del acta: no se cambia. Añade un caso nuevo.")
    anterior = c.status
    for k, v in cambios.items():
        setattr(c, k, v)
    if cambia_la_prueba and c.status == "observado":
        # Lo que el cliente observó ya no es lo mismo: tiene que volver a comprobarlo.
        c.status = "pendiente"
        c.decided_at = None
        c.decided_by = None
    db.flush()
    _auditar(db, user, c, "acceptance_case.updated",
             {"from": anterior, "fields": sorted(cambios)} if anterior != c.status else {"fields": sorted(cambios)})
    db.commit()
    return _vista(db, user, p)


def quitar_caso(db: Session, user: CurrentUser, case_id: int) -> VistaEquipoOut:
    c, p = _caso(db, user, case_id)
    if user.role not in _ADMINS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    if c.status == "aprobado":
        raise HTTPException(status.HTTP_409_CONFLICT, "Un caso aprobado no se puede quitar.")
    _auditar(db, user, c, "acceptance_case.deleted")
    db.execute(delete(AcceptanceCaseRequirement).where(AcceptanceCaseRequirement.case_id == c.id))
    db.delete(c)
    db.commit()
    return _vista(db, user, p)


def decidir_caso(db: Session, user: CurrentUser, case_id: int, payload: DecisionIn) -> VistaClienteOut:
    c, p = _caso(db, user, case_id)
    if user.role != _CLIENTE:
        # El equipo no decide por el cliente.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo el cliente aprueba u observa un caso.")
    if c.status == "aprobado":
        raise HTTPException(status.HTTP_409_CONFLICT, "Este caso ya está aprobado.")
    nota = (payload.note or "").strip() or None
    if payload.decision == "observado" and (nota is None or len(nota) < 5):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            "Cuenta qué no funcionó (al menos 5 caracteres).")
    anterior = c.status
    c.status = payload.decision
    c.client_note = nota
    c.decided_at = utcnow()
    c.decided_by = user.id
    db.flush()
    _auditar(db, user, c, f"acceptance_case.{payload.decision}", {"from": anterior})
    db.commit()
    return _vista(db, user, p)
