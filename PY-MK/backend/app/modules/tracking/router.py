"""Seguimiento de un proyecto: la misma vista para el cliente y para el especialista.

    GET   /tracking/projects/{id}              la vista (se adapta a quien la pide)
    PATCH /tracking/projects/{id}/phase        cambiar de fase                (equipo)
    POST  /tracking/projects/{id}/updates      publicar un avance             (equipo)
    PUT   /tracking/projects/{id}/devices      fijar los equipos del proyecto (equipo)
    PATCH /tracking/tasks/{id}/phase           a que fase pertenece una tarea (equipo)
    GET   /tracking/projects/{id}/phases       etapas del proyecto, para editarlas (admin)
    PUT   /tracking/projects/{id}/phases       nombre, peso, si aplica y % de cada etapa (admin)
    GET   /tracking/projects/{id}/phases/github       avance desde GitHub sin guardarlo (admin)
    POST  /tracking/projects/{id}/phases/sync-github  guardar el avance desde GitHub (admin)

## Quien ve que

- **Cliente:** solo SU proyecto, y de la bitacora solo lo marcado `visible_to_client`.
  Del equipo ve nombre y rol, **nunca** el correo. De los equipos, **nunca** la IP.
- **Colaborador:** solo los proyectos donde es miembro. Puede avanzar el proyecto.
- **Admin / super admin:** los de su organizacion.

Lo que no le corresponde a quien pregunta devuelve **404**, no 403: no se confirma que
exista. Esa regla es la que impide que un cliente descubra el proyecto de otro.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.tracking import service
from app.modules.tracking.schemas import (
    AvanceIn,
    EquiposIn,
    EtapaIn,
    EtapaOut,
    FaseIn,
    GitHubProgressOut,
    SyncOut,
    TareaFaseIn,
    VistaOut,
)

router = APIRouter(prefix="/tracking", tags=["tracking"])


@router.get("/projects/{project_id}", response_model=VistaOut)
def ver_seguimiento(project_id: int, user: CurrentUser = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    return service.ver_seguimiento(db, user, project_id)


@router.patch("/projects/{project_id}/phase", response_model=VistaOut)
def cambiar_fase(project_id: int, payload: FaseIn, user: CurrentUser = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    return service.cambiar_fase(db, user, project_id, payload)


@router.get("/projects/{project_id}/phases", response_model=list[EtapaOut])
def ver_etapas(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ver_etapas(db, user, project_id)


@router.put("/projects/{project_id}/phases", response_model=list[EtapaOut])
def editar_etapas(project_id: int, payload: list[EtapaIn], user: CurrentUser = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    return service.editar_etapas(db, user, project_id, payload)


@router.get("/projects/{project_id}/phases/github", response_model=GitHubProgressOut)
def get_github_progress(project_id: int, user: CurrentUser = Depends(get_current_user),
                        db: Session = Depends(get_db)):
    """Consulta los hitos sin cambiar las etapas ni la fecha de sincronización."""
    return service.get_github_progress(db, user, project_id)


@router.post("/projects/{project_id}/phases/sync-github", response_model=SyncOut)
def sincronizar_github(project_id: int, user: CurrentUser = Depends(get_current_user),
                       db: Session = Depends(get_db)):
    """Lee los hitos de los repositorios del proyecto y guarda el % de cada etapa."""
    return service.sincronizar_github(db, user, project_id)


@router.post("/projects/{project_id}/updates", response_model=VistaOut,
             status_code=status.HTTP_201_CREATED)
def publicar_avance(project_id: int, payload: AvanceIn, user: CurrentUser = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    return service.publicar_avance(db, user, project_id, payload)


@router.put("/projects/{project_id}/devices", response_model=VistaOut)
def fijar_equipos(project_id: int, payload: EquiposIn, user: CurrentUser = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    return service.fijar_equipos(db, user, project_id, payload)


@router.patch("/tasks/{task_id}/phase", response_model=dict)
def fase_de_tarea(task_id: int, payload: TareaFaseIn, user: CurrentUser = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    return service.fase_de_tarea(db, user, task_id, payload)
