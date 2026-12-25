"""Ideas de proyecto. Solo admins; cada uno ve las de sus líneas.

    GET    /project-ideas               lista
    POST   /project-ideas               crear
    PUT    /project-ideas/{id}          editar
    DELETE /project-ideas/{id}          borrar, si no se convirtió
    POST   /project-ideas/{id}/convert  crear el proyecto
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.ideas import service
from app.modules.ideas.schemas import IdeaIn, IdeaUpdate, ConvertirIn, IdeaOut

router = APIRouter(prefix="/project-ideas", tags=["project-ideas"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("", response_model=list[IdeaOut])
def listar(user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.listar(db, user)


@router.post("", response_model=IdeaOut, status_code=status.HTTP_201_CREATED)
def crear(payload: IdeaIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.crear(db, user, payload)


@router.put("/{idea_id}", response_model=IdeaOut)
def editar(idea_id: int, payload: IdeaUpdate, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.editar(db, user, idea_id, payload)


@router.delete("/{idea_id}", status_code=status.HTTP_204_NO_CONTENT)
def borrar(idea_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)) -> None:
    return service.borrar(db, user, idea_id)


@router.post("/{idea_id}/convert", response_model=IdeaOut, status_code=status.HTTP_201_CREATED)
def convertir(idea_id: int, payload: ConvertirIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    """El proyecto nace en planificación. La conversión restringida asigna al responsable.

    La ruta es del módulo Ideas, pero crea un proyecto: también hace falta ese módulo.
    """
    return service.convertir(db, user, idea_id, payload)
