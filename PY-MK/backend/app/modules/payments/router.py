"""Hitos de pago de un proyecto (C3): cuanto se cobra, cuando y en que estado esta.

    GET    /payment-milestones                 los de todos los proyectos (admin)
    GET    /payment-milestones/projects/{id}   los hitos y el resumen   (admin o el cliente dueno)
    GET    /payment-milestones/clients/{id}    los de todos sus proyectos (admin)
    POST   /payment-milestones/projects/{id}   crear un hito            (admin)
    PUT    /payment-milestones/{id}            editar o cambiar estado  (admin)
    DELETE /payment-milestones/{id}            quitar uno no pagado     (admin)

Solo estado: no hay pasarela, ni datos bancarios, ni comprobantes.

## Quien ve que

- **Admin / super admin:** los de su organizacion, y los gestiona.
- **Cliente:** solo los de SU proyecto, en lectura.
- **Colaborador:** nada. Lo que cobra la empresa no es parte de su trabajo (403 por rol).

Un proyecto ajeno devuelve **404**, no 403: no se confirma que exista.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.payments import service
from app.modules.payments.estimate_routes import router as estimate_router
from app.modules.payments.schemas import CobrosOut, HitoIn, HitoUpdate, HitosOut, PagosClienteOut

router = APIRouter(prefix="/payment-milestones", tags=["payment-milestones"])
router.include_router(estimate_router)


@router.get("", response_model=CobrosOut)
def ver_cobros(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ver_cobros(db, user)


@router.get("/projects/{project_id}", response_model=HitosOut)
def ver_hitos(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ver_hitos(db, user, project_id)


@router.get("/clients/{client_id}", response_model=PagosClienteOut)
def ver_pagos_del_cliente(client_id: int, user: CurrentUser = Depends(get_current_user),
                          db: Session = Depends(get_db)):
    return service.ver_pagos_del_cliente(db, user, client_id)


@router.post("/projects/{project_id}", response_model=HitosOut, status_code=status.HTTP_201_CREATED)
def crear_hito(project_id: int, payload: HitoIn, user: CurrentUser = Depends(get_current_user),
               db: Session = Depends(get_db)):
    return service.crear_hito(db, user, project_id, payload)


@router.put("/{milestone_id}", response_model=HitosOut)
def editar_hito(milestone_id: int, payload: HitoUpdate, user: CurrentUser = Depends(get_current_user),
                db: Session = Depends(get_db)):
    return service.editar_hito(db, user, milestone_id, payload)


@router.delete("/{milestone_id}", response_model=HitosOut)
def quitar_hito(milestone_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Devuelve la vista actualizada (no 204): el cliente HTTP del panel siempre espera JSON."""
    return service.quitar_hito(db, user, milestone_id)
