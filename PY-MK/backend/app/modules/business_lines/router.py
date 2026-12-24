"""Líneas de negocio y a quién se asignan.

Las gestiona solo el super_admin, que las tiene todas. El filtro de datos está en
`app/common/filtro_lineas.py`.
"""

from __future__ import annotations

import json
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.alcance import trabajo_por_cliente
from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import limite_de
from app.core.lineas import CATALOGO
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.client import Client
from app.db.models.enums import RoleCode
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.business_lines.asignadas import lineas_de

router = APIRouter(prefix="/business-lines", tags=["business-lines"])

_SUPER_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value)
_EQUIPO = (RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR)
_ASIGNABLES = (RoleCode.ADMIN, RoleCode.COLLABORATOR)

Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]


class LineaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{1,29}$")]
    name: Nombre
    description: str | None = Field(default=None, max_length=255)
    family: Literal["sec", "dev"] | None = None


class LineaPatch(BaseModel):
    """El código no cambia: es la referencia estable."""

    model_config = ConfigDict(extra="forbid")

    name: Nombre | None = None
    description: str | None = Field(default=None, max_length=255)
    family: Literal["sec", "dev"] | None = None
    is_active: bool | None = None


class LineaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str | None
    family: str | None
    is_active: bool


class AccesoLineaOut(BaseModel):
    user_id: int
    full_name: str
    email: str
    role_code: str
    is_active: bool
    all_lines: bool
    line_ids: list[int]


class ClienteVisibleOut(BaseModel):
    id: int
    company_name: str
    reasons: list[str]


class AlcanceOut(BaseModel):
    """`all_clients`: super_admin y admins con todas las líneas."""

    user_id: int
    all_clients: bool
    clients: list[ClienteVisibleOut]


class AccesoLineaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_ids: list[int] = Field(max_length=100)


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


@router.get("/me", response_model=list[LineaOut])
def mis_lineas(
    user: CurrentUser = Depends(require_roles(*[r.value for r in _EQUIPO])), db: Session = Depends(get_db)
):
    return lineas_de(db, user)


@router.get("/", response_model=list[LineaOut])
def listar(user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    return db.scalars(select(BusinessLine).where(
        BusinessLine.organization_id == user.organization_id).order_by(BusinessLine.id)).all()


@router.post("/", response_model=LineaOut, status_code=status.HTTP_201_CREATED)
def crear(payload: LineaIn, user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    linea = BusinessLine(organization_id=user.organization_id, **payload.model_dump())
    db.add(linea)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe una línea con ese código") from None
    AuditService(db).record(user.organization_id, "business_line.created", "business_lines", str(linea.id), user.id)
    return linea


@router.post("/catalog", response_model=list[LineaOut])
def cargar_catalogo(user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    """Añade las líneas del catálogo que falten. No modifica las que ya existen."""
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
    return listar(user, db)


@router.get("/access", response_model=list[AccesoLineaOut])
def accesos(user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    usuarios = db.scalars(select(User).where(
        User.organization_id == user.organization_id, User.role_code.in_(_EQUIPO)
    ).order_by(User.full_name, User.id)).all()
    por_usuario: dict[int, list[int]] = {}
    for uid, lid in db.execute(
        select(UserLine.user_id, UserLine.line_id).join(BusinessLine, BusinessLine.id == UserLine.line_id)
        .where(BusinessLine.organization_id == user.organization_id)
    ):
        por_usuario.setdefault(uid, []).append(lid)
    return [_acceso(u, por_usuario.get(u.id, [])) for u in usuarios]


@router.get("/access/{user_id}/clients", response_model=AlcanceOut)
def alcance(user_id: int, user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    """Qué clientes alcanza una persona del equipo y por qué trabajo."""
    persona = db.scalar(select(User).where(
        User.id == user_id, User.organization_id == user.organization_id, User.role_code.in_(_EQUIPO)))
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


@router.put("/access/{user_id}", response_model=AccesoLineaOut)
def asignar(
    user_id: int, payload: AccesoLineaIn,
    user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db),
):
    """Sustituye las líneas de una persona por las enviadas."""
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


@router.patch("/{line_id}", response_model=LineaOut)
def editar(
    line_id: int, payload: LineaPatch,
    user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db),
):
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
