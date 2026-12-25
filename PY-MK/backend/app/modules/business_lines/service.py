"""Reglas de las líneas: alta, catálogo, asignación y alcance por persona."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.alcance import trabajo_por_cliente
from app.common.filtro_lineas import limite_de
from app.core.lineas import CATALOGO
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.client import Client
from app.db.models.enums import RoleCode
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.business_lines.asignadas import lineas_de
from app.modules.business_lines.schemas import (
    AccesoLineaIn,
    AccesoLineaOut,
    AlcanceOut,
    ClienteVisibleOut,
    LineaIn,
    LineaOut,
    LineaPatch,
)

EQUIPO = (RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR)
_ASIGNABLES = (RoleCode.ADMIN, RoleCode.COLLABORATOR)


def _linea(db: Session, user: CurrentUser, line_id: int) -> BusinessLine:
    linea = db.scalar(select(BusinessLine).where(
        BusinessLine.id == line_id, BusinessLine.organization_id == user.organization_id))
    if linea is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Línea no encontrada")
    return linea


def _acceso(u: User, ids: list[int]) -> AccesoLineaOut:
    total = u.role_code == RoleCode.SUPER_ADMIN
    return AccesoLineaOut(
        user_id=u.id, full_name=u.full_name, email=u.email, role_code=u.role_code.value,
        is_active=u.is_active, all_lines=total, line_ids=[] if total else sorted(ids),
    )


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def mis_lineas(db: Session, user: CurrentUser) -> list[LineaOut]:
    return lineas_de(db, user)


def listar(db: Session, user: CurrentUser) -> list[LineaOut]:
    return db.scalars(select(BusinessLine).where(
        BusinessLine.organization_id == user.organization_id).order_by(BusinessLine.id)).all()


def crear(db: Session, user: CurrentUser, payload: LineaIn) -> LineaOut:
    linea = BusinessLine(organization_id=user.organization_id, **payload.model_dump())
    db.add(linea)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe una línea con ese código") from None
    AuditService(db).record(user.organization_id, "business_line.created", "business_lines", str(linea.id), user.id)
    return linea


def cargar_catalogo(db: Session, user: CurrentUser) -> list[LineaOut]:
    existentes = set(db.scalars(select(BusinessLine.code).where(
        BusinessLine.organization_id == user.organization_id)).all())
    nuevas = [
        BusinessLine(organization_id=user.organization_id, code=c, name=n, description=d, family=f, is_active=a)
        for c, n, d, f, a in CATALOGO if c not in existentes
    ]
    if nuevas:
        db.add_all(nuevas)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status.HTTP_409_CONFLICT, "El catálogo se está cargando. Recarga la página.") from None
        AuditService(db).record(
            user.organization_id, "business_line.catalog_loaded", "business_lines", None, user.id,
            metadata_json=json.dumps({"codes": [x.code for x in nuevas]}),
        )
    return listar(db, user)


def accesos(db: Session, user: CurrentUser) -> list[AccesoLineaOut]:
    usuarios = db.scalars(select(User).where(
        User.organization_id == user.organization_id, User.role_code.in_(EQUIPO)
    ).order_by(User.full_name, User.id)).all()
    por_usuario: dict[int, list[int]] = {}
    for uid, lid in db.execute(
        select(UserLine.user_id, UserLine.line_id).join(BusinessLine, BusinessLine.id == UserLine.line_id)
        .where(BusinessLine.organization_id == user.organization_id)
    ):
        por_usuario.setdefault(uid, []).append(lid)
    return [_acceso(u, por_usuario.get(u.id, [])) for u in usuarios]


def alcance(db: Session, user: CurrentUser, user_id: int) -> AlcanceOut:
    persona = db.scalar(select(User).where(
        User.id == user_id, User.organization_id == user.organization_id, User.role_code.in_(EQUIPO)))
    if persona is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuario no encontrado")
    motivos: dict[int, list[str]] = {}
    if persona.role_code == RoleCode.COLLABORATOR:
        for motivo, ids in trabajo_por_cliente(user_id).items():
            for cid in set(db.scalars(ids)):
                motivos.setdefault(cid, []).append(motivo)
    else:
        lim = limite_de(db, CurrentUser(
            id=persona.id, organization_id=persona.organization_id, email=persona.email,
            role=persona.role_code.value, full_name=persona.full_name))
        if lim is None:
            return AlcanceOut(user_id=user_id, all_clients=True, clients=[])
        motivos = {cid: ["linea"] for cid in db.scalars(select(Client.id).where(lim.condicion("clients", Client)))}
    clientes = db.scalars(select(Client).where(
        Client.id.in_(motivos), Client.organization_id == user.organization_id
    ).order_by(Client.company_name, Client.id))
    return AlcanceOut(user_id=user_id, all_clients=False, clients=[
        ClienteVisibleOut(id=c.id, company_name=c.company_name, reasons=motivos[c.id]) for c in clientes])


def asignar(db: Session, user: CurrentUser, user_id: int, payload: AccesoLineaIn) -> AccesoLineaOut:
    # Bloquea la fila: dos cambios a la vez sobre la misma persona van en orden.
    persona = db.scalar(select(User).where(
        User.id == user_id, User.organization_id == user.organization_id).with_for_update())
    if persona is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuario no encontrado")
    if persona.role_code not in _ASIGNABLES:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Las líneas se asignan solo a admins y colaboradores")
    ids = set(payload.line_ids)
    validas = set(db.scalars(select(BusinessLine.id).where(
        BusinessLine.id.in_(ids), BusinessLine.organization_id == user.organization_id)).all())
    if validas != ids:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Línea no encontrada")
    antes = set(db.scalars(select(UserLine.line_id).where(UserLine.user_id == user_id)).all())
    if antes != ids:
        db.execute(delete(UserLine).where(UserLine.user_id == user_id, UserLine.line_id.in_(antes - ids)))
        db.add_all([UserLine(user_id=user_id, line_id=i) for i in sorted(ids - antes)])
        AuditService(db).record(
            user.organization_id, "user.lines_updated", "users", str(user_id), user.id,
            metadata_json=json.dumps({"before": sorted(antes), "after": sorted(ids)}),
        )
    return _acceso(persona, list(ids))


def editar(db: Session, user: CurrentUser, line_id: int, payload: LineaPatch) -> LineaOut:
    linea = _linea(db, user, line_id)
    datos = payload.model_dump(exclude_unset=True)
    if any(datos.get(k, "") is None for k in ("name", "is_active")):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El nombre y el estado no pueden quedar vacíos")
    cambios = {k: v for k, v in datos.items() if getattr(linea, k) != v}
    if cambios:
        for k, v in cambios.items():
            setattr(linea, k, v)
        AuditService(db).record(
            user.organization_id, "business_line.updated", "business_lines", str(line_id), user.id,
            metadata_json=json.dumps(cambios, ensure_ascii=False),
        )
    return linea
