"""Levantamiento de requisitos de un proyecto, por versiones.

    GET    /requirements/projects/{id}              versiones visibles   (equipo del proyecto o su cliente)
    POST   /requirements/projects/{id}/versions     abrir un borrador    (admin o colaborador del proyecto)
    PUT    /requirements/versions/{id}              resumen del borrador (admin o colaborador del proyecto)
    DELETE /requirements/versions/{id}              quitar un borrador   (admin)
    POST   /requirements/versions/{id}/send         enviar al cliente    (admin)
    POST   /requirements/versions/{id}/decision     aprobar u observar   (solo el cliente del proyecto)
    POST   /requirements/versions/{id}/items        añadir un requisito  (admin o colaborador del proyecto)
    PUT    /requirements/items/{id}                 corregirlo           (admin o colaborador del proyecto)
    DELETE /requirements/items/{id}                 quitarlo             (admin o colaborador del proyecto)

## Reglas

- El cliente no ve borradores (404) ni las notas internas (`source_note`).
- Solo se escribe en un borrador. Enviada, la versión queda fija (409): el
  cambio va en la siguiente, que nace como copia de la última.
- Un proyecto tiene como mucho una versión abierta (borrador o enviada).
- No se envía una versión vacía ni la de un proyecto sin cliente (409).
- Toda escritura bloquea antes la fila de la versión: enviar y escribir a la
  vez no puede dejar al cliente decidiendo sobre un texto que cambió.
- Lo ajeno (otro proyecto, otro cliente, otra organización) devuelve 404.
- La auditoría guarda qué pasó, sin copiar el texto de los requisitos.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.requirements import service
from app.modules.requirements.schemas import (
    ApprovalConfigIn,
    ApprovalConfigOut,
    RequisitoIn,
    RequisitoUpdate,
    RequisitosClienteOut,
    RequisitosDecisionIn,
    RequisitosEquipoOut,
    RequisitosResumenIn,
)

router = APIRouter(prefix="/requirements", tags=["requirements"])


@router.get("/projects/{project_id}", response_model=RequisitosEquipoOut | RequisitosClienteOut)
def ver_requisitos(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ver_requisitos(db, user, project_id)


@router.get("/projects/{project_id}/approval", response_model=ApprovalConfigOut)
def ver_aprobacion(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ver_aprobacion(db, user, project_id)


@router.put("/projects/{project_id}/approval", response_model=ApprovalConfigOut)
def configurar_aprobacion(project_id: int, payload: ApprovalConfigIn,
                         user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.configurar_aprobacion(db, user, project_id, payload)


@router.post("/projects/{project_id}/versions", response_model=RequisitosEquipoOut, status_code=status.HTTP_201_CREATED)
def abrir_version(project_id: int, payload: RequisitosResumenIn, user: CurrentUser = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    return service.abrir_version(db, user, project_id, payload)


@router.put("/versions/{version_id}", response_model=RequisitosEquipoOut)
def editar_resumen(version_id: int, payload: RequisitosResumenIn, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    return service.editar_resumen(db, user, version_id, payload)


@router.delete("/versions/{version_id}", response_model=RequisitosEquipoOut)
def quitar_borrador(version_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Devuelve la vista (no 204): el cliente HTTP del panel siempre espera JSON."""
    return service.quitar_borrador(db, user, version_id)


@router.post("/versions/{version_id}/send", response_model=RequisitosEquipoOut)
def enviar(version_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.enviar(db, user, version_id)


@router.post("/versions/{version_id}/decision", response_model=RequisitosClienteOut)
def decidir(version_id: int, payload: RequisitosDecisionIn, user: CurrentUser = Depends(get_current_user),
            db: Session = Depends(get_db)):
    return service.decidir(db, user, version_id, payload)


@router.post("/versions/{version_id}/items", response_model=RequisitosEquipoOut, status_code=status.HTTP_201_CREATED)
def crear_item(version_id: int, payload: RequisitoIn, user: CurrentUser = Depends(get_current_user),
               db: Session = Depends(get_db)):
    return service.crear_item(db, user, version_id, payload)


@router.put("/items/{item_id}", response_model=RequisitosEquipoOut)
def editar_item(item_id: int, payload: RequisitoUpdate, user: CurrentUser = Depends(get_current_user),
                db: Session = Depends(get_db)):
    return service.editar_item(db, user, item_id, payload)


@router.delete("/items/{item_id}", response_model=RequisitosEquipoOut)
def quitar_item(item_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.quitar_item(db, user, item_id)
