"""Soluciones: qué proyectos y posibles clientes van juntos. Solo admins.

    GET  /solutions                       soluciones con sus proyectos y posibles clientes
    POST /solutions                       crear
    PUT  /solutions/{id}                  nombre, descripción, activa
    PUT  /solutions/{id}/items            qué proyectos y posibles clientes tiene
    POST /solutions/{id}/prospects        registrar un posible cliente aquí
    GET  /solutions/related/{project_id}  proyectos relacionados: misma empresa o misma solución

Un posible cliente es un lead: hay una sola lista. Relacionar no da acceso a
nada ni lo ve el cliente.
"""

from __future__ import annotations

import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.modulos_persona import exigir_destino, permite_destino
from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.client import Client
from app.db.models.enums import LeadStatus, RoleCode
from app.db.models.lead import Lead
from app.db.models.project import Project
from app.db.models.solution import Solution, SolutionLead, SolutionProject
from app.modules.audit.services.audit_service import AuditService

router = APIRouter(prefix="/solutions", tags=["solutions"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)

Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
Texto = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


class ProyectoOut(BaseModel):
    id: int
    name: str
    status: str
    client_id: int | None
    client_name: str | None


class PosibleClienteOut(BaseModel):
    id: int
    company_name: str | None
    contact_name: str
    status: str


class SolucionOut(BaseModel):
    id: int
    name: str
    description: str | None
    is_active: bool
    projects: list[ProyectoOut]
    prospects: list[PosibleClienteOut]


class SolucionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Nombre
    description: Texto | None = None
    is_active: bool = True


class ElementosIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_ids: list[int] = Field(max_length=500)
    lead_ids: list[int] = Field(max_length=500)


class PosibleClienteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=150)] | None = None
    contact_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=150)]
    email: EmailStr | None = None
    phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)] | None = None
    message: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None

    @model_validator(mode="after")
    def _localizable(self):
        if not self.email and not self.phone:
            raise ValueError("Escribe un correo o un teléfono")
        return self


class RelacionadosOut(BaseModel):
    same_client: list[ProyectoOut]
    by_solution: list[SolucionOut]


def _proyectos(db: Session, user: CurrentUser, *donde) -> list[ProyectoOut]:
    org = user.organization_id
    clientes = permite_destino(db, user, "clients")
    filas = db.execute(select(Project, Client.company_name).outerjoin(
        Client, (Client.id == Project.client_id) & (Client.organization_id == org))
                       .where(Project.organization_id == org, *donde).order_by(Project.name, Project.id))
    return [ProyectoOut(id=p.id, name=p.name, status=p.status.value, client_id=p.client_id if clientes else None,
                        client_name=n if clientes else None)
            for p, n in filas]


def _salida(db: Session, user: CurrentUser, soluciones: list[Solution]) -> list[SolucionOut]:
    org = user.organization_id
    ids = [s.id for s in soluciones]
    pares = db.execute(select(SolutionProject.solution_id, SolutionProject.project_id)
                       .where(SolutionProject.solution_id.in_(ids))).all() if permite_destino(db, user, "projects") else []
    proyectos = {p.id: p for p in _proyectos(db, user, Project.id.in_([x for _, x in pares]))} if pares else {}
    leads = db.execute(select(SolutionLead.solution_id, Lead).join(Lead, Lead.id == SolutionLead.lead_id)
                       .where(SolutionLead.solution_id.in_(ids), Lead.organization_id == org)
                       .order_by(Lead.id.desc())).all() if permite_destino(db, user, "leads") else []
    return [SolucionOut(
        id=s.id, name=s.name, description=s.description, is_active=s.is_active,
        projects=sorted((proyectos[x] for sid, x in pares if sid == s.id and x in proyectos), key=lambda p: (p.name, p.id)),
        prospects=[PosibleClienteOut(id=x.id, company_name=x.company_name, contact_name=x.contact_name, status=x.status.value)
                   for sid, x in leads if sid == s.id],
    ) for s in soluciones]


def _solucion(db: Session, user: CurrentUser, solution_id: int) -> Solution:
    # Bloquea: dos cambios a la vez no se mezclan.
    s = db.scalar(select(Solution).where(
        Solution.id == solution_id, Solution.organization_id == user.organization_id).with_for_update())
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Solución no encontrada")
    return s


def _auditar(db: Session, user: CurrentUser, accion: str, s: Solution, datos: dict) -> None:
    AuditService(db).record(user.organization_id, accion, "solutions", str(s.id), user.id, metadata_json=json.dumps(datos))


def _guardar_nombre(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya hay una solución con ese nombre") from None


@router.get("", response_model=list[SolucionOut])
def listar(user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return _salida(db, user, list(db.scalars(select(Solution).where(
        Solution.organization_id == user.organization_id).order_by(Solution.is_active.desc(), Solution.name))))


@router.post("", response_model=SolucionOut, status_code=status.HTTP_201_CREATED)
def crear(payload: SolucionIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    s = Solution(organization_id=user.organization_id, **payload.model_dump())
    db.add(s)
    _guardar_nombre(db)
    _auditar(db, user, "solution.created", s, {"name": s.name})
    return _salida(db, user, [s])[0]


@router.put("/{solution_id}", response_model=SolucionOut)
def editar(solution_id: int, payload: SolucionIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    s = _solucion(db, user, solution_id)
    for campo, valor in payload.model_dump().items():
        setattr(s, campo, valor)
    _guardar_nombre(db)
    _auditar(db, user, "solution.updated", s, payload.model_dump())
    return _salida(db, user, [s])[0]


@router.put("/{solution_id}/items", response_model=SolucionOut)
def relacionar(solution_id: int, payload: ElementosIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    s = _solucion(db, user, solution_id)
    exigir_destino(db, user, "projects")
    exigir_destino(db, user, "leads")
    for modelo, ids in ((Project, set(payload.project_ids)), (Lead, set(payload.lead_ids))):
        propios = set(db.scalars(select(modelo.id).where(
            modelo.id.in_(ids), modelo.organization_id == user.organization_id)))
        if propios != ids:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto o posible cliente no encontrado")
    # El filtro por línea rige sobre SELECT. No desvincular filas que el editor no ve.
    for modelo, enlace, clave in ((Project, SolutionProject, SolutionProject.project_id),
                                   (Lead, SolutionLead, SolutionLead.lead_id)):
        visibles = list(db.scalars(select(modelo.id).join(enlace, clave == modelo.id).where(
            enlace.solution_id == s.id, modelo.organization_id == user.organization_id)))
        if visibles:
            db.execute(delete(enlace).where(enlace.solution_id == s.id, clave.in_(visibles)))
    db.add_all([SolutionProject(solution_id=s.id, project_id=x) for x in sorted(set(payload.project_ids))])
    db.add_all([SolutionLead(solution_id=s.id, lead_id=x) for x in sorted(set(payload.lead_ids))])
    db.flush()
    _auditar(db, user, "solution.items_updated", s,
             {"projects": sorted(set(payload.project_ids)), "leads": sorted(set(payload.lead_ids))})
    return _salida(db, user, [s])[0]


@router.post("/{solution_id}/prospects", response_model=SolucionOut, status_code=status.HTTP_201_CREATED)
def registrar_posible(solution_id: int, payload: PosibleClienteIn, user: CurrentUser = Depends(_ADMIN),
                      db: Session = Depends(get_db)):
    s = _solucion(db, user, solution_id)
    exigir_destino(db, user, "leads", editar=True)
    # `leads.email` no admite nulo: sin correo queda vacío y al convertir no se copia.
    lead = Lead(organization_id=user.organization_id, company_name=payload.company_name or None,
                contact_name=payload.contact_name, email=payload.email or "", phone=payload.phone or None,
                message=payload.message or None, interest_area=s.name, source="equipo", status=LeadStatus.NEW)
    db.add(lead)
    db.flush()
    db.add(SolutionLead(solution_id=s.id, lead_id=lead.id))
    db.flush()
    _auditar(db, user, "solution.prospect_created", s, {"lead_id": lead.id})
    return _salida(db, user, [s])[0]


@router.get("/related/{project_id}", response_model=RelacionadosOut)
def relacionados(project_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    exigir_destino(db, user, "projects")
    org = user.organization_id
    p = db.scalar(select(Project).where(Project.id == project_id, Project.organization_id == org))
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    suyas = list(db.scalars(select(Solution).join(SolutionProject, SolutionProject.solution_id == Solution.id).where(
        SolutionProject.project_id == p.id, Solution.organization_id == org).order_by(Solution.name)))
    salida = _salida(db, user, suyas)
    for s in salida:
        s.projects = [x for x in s.projects if x.id != p.id]
    return RelacionadosOut(
        same_client=_proyectos(db, user, Project.client_id == p.client_id, Project.id != p.id) if p.client_id and permite_destino(db, user, "clients") else [],
        by_solution=salida)
