"""Pruebas de aceptación (UAT) de un proyecto (35-P-05).

    GET    /acceptance-cases/projects/{id}   casos y resumen          (equipo del proyecto o su cliente)
    POST   /acceptance-cases/projects/{id}   escribir un caso         (admin o colaborador del proyecto)
    PUT    /acceptance-cases/{id}            corregir un caso         (admin o colaborador del proyecto)
    DELETE /acceptance-cases/{id}            quitar uno no aprobado   (admin)
    POST   /acceptance-cases/projects/{id}/acta   preparar el acta de conformidad (quien publica documentos)
    PUT    /acceptance-cases/{id}/requirements   qué requisitos comprueba (admin o colaborador del proyecto)
    GET    /acceptance-cases/projects/{id}/coverage   requisitos y sus pruebas (equipo del proyecto)
    POST   /acceptance-cases/{id}/decision   aprobar u observar       (solo el cliente del proyecto)

## Quién hace qué

- **Admin / super admin:** todo, en los proyectos de su organización.
- **Colaborador:** escribe y corrige casos de los proyectos donde es miembro.
  No decide por el cliente y no borra.
- **Cliente:** ve los casos de SU proyecto y los marca. Observar exige nota
  (≥5 caracteres), como en C1. Un caso aprobado ya no cambia: es la evidencia
  del acta de conformidad.

Lo ajeno (otro proyecto, otro cliente, otra organización) devuelve **404**.

## Reglas

- Si el equipo cambia lo que se comprueba (título, pasos o resultado esperado)
  en un caso ya decidido, vuelve a `pendiente`: el cliente tiene que verlo de
  nuevo. Un caso aprobado no se corrige ni se borra (409); se añade otro.
- `ready_for_signoff`: hay casos y todos están aprobados. Es la señal para
  generar el acta de conformidad (35-P-06).
- Los textos no admiten nada con forma de clave (422).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.acceptance import service
from app.modules.acceptance.schemas import (
    CasoIn,
    CasoUpdate,
    CoberturaOut,
    DecisionIn,
    RequisitosDelCasoIn,
    VistaClienteOut,
    VistaEquipoOut,
)
from app.modules.docs.schemas import ProjectDocRead

router = APIRouter(prefix="/acceptance-cases", tags=["acceptance-cases"])


@router.get("/projects/{project_id}", response_model=VistaEquipoOut | VistaClienteOut)
def ver_casos(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ver_casos(db, user, project_id)


@router.post("/projects/{project_id}", response_model=VistaEquipoOut, status_code=status.HTTP_201_CREATED)
def crear_caso(project_id: int, payload: CasoIn, user: CurrentUser = Depends(get_current_user),
               db: Session = Depends(get_db)):
    return service.crear_caso(db, user, project_id, payload)


@router.get("/projects/{project_id}/coverage", response_model=CoberturaOut)
def ver_cobertura(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ver_cobertura(db, user, project_id)


@router.put("/{case_id}/requirements", response_model=VistaEquipoOut)
def enlazar_requisitos(case_id: int, payload: RequisitosDelCasoIn, user: CurrentUser = Depends(get_current_user),
                       db: Session = Depends(get_db)):
    """También en un caso aprobado: no cambia lo que se comprobó."""
    return service.enlazar_requisitos(db, user, case_id, payload)


@router.post("/projects/{project_id}/acta", response_model=ProjectDocRead, status_code=status.HTTP_201_CREATED)
def preparar_acta(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Crea el acta en borrador e interna. Publicarla es otra acción, del equipo."""
    return service.preparar_acta(db, user, project_id)


@router.put("/{case_id}", response_model=VistaEquipoOut)
def editar_caso(case_id: int, payload: CasoUpdate, user: CurrentUser = Depends(get_current_user),
                db: Session = Depends(get_db)):
    return service.editar_caso(db, user, case_id, payload)


@router.delete("/{case_id}", response_model=VistaEquipoOut)
def quitar_caso(case_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Devuelve la vista (no 204): el cliente HTTP del panel siempre espera JSON."""
    return service.quitar_caso(db, user, case_id)


@router.post("/{case_id}/decision", response_model=VistaClienteOut)
def decidir_caso(case_id: int, payload: DecisionIn, user: CurrentUser = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    return service.decidir_caso(db, user, case_id, payload)
