"""Evidencias de un proyecto: un enlace por paso, con la herramienta usada.

    GET    /projects/{id}/evidence              equipo del proyecto; su cliente, solo las que se le muestran
    POST   /projects/{id}/evidence              equipo del proyecto
    PUT    /projects/{id}/evidence/{ev_id}      quien la añadió o un admin
    DELETE /projects/{id}/evidence/{ev_id}      quien la añadió o un admin

Mostrarla al cliente, y cambiar o quitar una ya mostrada, es de los admins.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.projects.schemas.evidence import EvidenciaIn, EvidenciasOut
from app.modules.projects.services import project_evidence_service as service

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("/{project_id}/evidence", response_model=EvidenciasOut)
def listar(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.listar(db, user, project_id)


@router.post("/{project_id}/evidence", response_model=EvidenciasOut, status_code=status.HTTP_201_CREATED)
def crear(project_id: int, payload: EvidenciaIn, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.crear(db, user, project_id, payload)


@router.put("/{project_id}/evidence/{ev_id}", response_model=EvidenciasOut)
def editar(project_id: int, ev_id: int, payload: EvidenciaIn, user: CurrentUser = Depends(get_current_user),
           db: Session = Depends(get_db)):
    return service.editar(db, user, project_id, ev_id, payload)


@router.delete("/{project_id}/evidence/{ev_id}", response_model=EvidenciasOut)
def quitar(project_id: int, ev_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Devuelve la vista (no 204). Solo quita el enlace."""
    return service.quitar(db, user, project_id, ev_id)
