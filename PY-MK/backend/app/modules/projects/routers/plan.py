"""El plan de un proyecto: de la plantilla a los pasos concretos y su cierre.

    GET    /projects/{id}/plan                          plan aprobado, borrador y siguiente acción   (equipo)
    POST   /projects/{id}/plan/draft                    abrir borrador: de una plantilla o del aprobado (admins)
    PUT    /projects/{id}/plan/draft                    cambiar el borrador; se envía completo       (admins)
    DELETE /projects/{id}/plan/draft                    quitar el borrador                           (admins)
    POST   /projects/{id}/plan/draft/approve            aprobar; sustituye al anterior               (admins)
    PUT    /projects/{id}/plan/steps/{paso}/assignment  responsable y fecha                          (admins)
    POST   /projects/{id}/plan/steps/{paso}/status      avanzar, bloquear, cerrar, omitir o reabrir

Con plan aprobado, la fase del proyecto es la del primer paso obligatorio abierto. Es la
única regla: el cambio manual de fase se rechaza. El cliente no ve el plan.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.projects.schemas.plan import AbrirIn, AprobarIn, AsignarIn, BorradorIn, EstadoIn, VistaOut
from app.modules.projects.services import project_plan_service as service

router = APIRouter(prefix="/projects", tags=["project-plan"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_EQUIPO = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)


@router.get("/{project_id}/plan", response_model=VistaOut)
def ver(project_id: int, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    return service.ver(db, user, project_id)


@router.post("/{project_id}/plan/draft", response_model=VistaOut, status_code=status.HTTP_201_CREATED)
def abrir(project_id: int, payload: AbrirIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.abrir(db, user, project_id, payload)


@router.put("/{project_id}/plan/draft", response_model=VistaOut)
def editar(project_id: int, payload: BorradorIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.editar(db, user, project_id, payload)


@router.delete("/{project_id}/plan/draft", response_model=VistaOut)
def quitar(project_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.quitar(db, user, project_id)


@router.post("/{project_id}/plan/draft/approve", response_model=VistaOut)
def aprobar(project_id: int, payload: AprobarIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.aprobar(db, user, project_id, payload)


@router.put("/{project_id}/plan/steps/{paso_id}/assignment", response_model=VistaOut)
def asignar(project_id: int, paso_id: int, payload: AsignarIn, user: CurrentUser = Depends(_ADMIN),
            db: Session = Depends(get_db)):
    return service.asignar(db, user, project_id, paso_id, payload)


@router.post("/{project_id}/plan/steps/{paso_id}/status", response_model=VistaOut)
def cambiar_estado(project_id: int, paso_id: int, payload: EstadoIn, user: CurrentUser = Depends(_EQUIPO),
                   db: Session = Depends(get_db)):
    return service.cambiar_estado(db, user, project_id, paso_id, payload)
