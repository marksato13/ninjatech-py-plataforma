"""Registro de despliegues de los sistemas del cliente (35-P-02).

    GET    /deployments                listar (filtros ?system_id= ?environment_id= ?project_id=)
    GET    /deployments/{id}           detalle
    POST   /deployments                registrar          (admin, o colaborador que ve el sistema)
    PUT    /deployments/{id}           corregir o cambiar el resultado (admin, o quien lo registró)
    DELETE /deployments/{id}           quitar un registro erróneo      (admin)

## Quién ve qué

Se apoya en la visibilidad de los sistemas (35-P-01): un despliegue se ve si
se ve su sistema.

- **Admin / super admin:** todo lo de su organización.
- **Colaborador:** los de los sistemas de sus proyectos; los registra él.
- **Cliente:** solo los despliegues a `prod` de sus sistemas que llegaron a
  producción (`ok` o `revertido`), con versión, fecha, resumen y resultado.
  Nunca el checklist, el plan de vuelta atrás ni quién lo hizo. Es otro
  esquema de salida, no un filtro sobre el mismo.

Lo ajeno devuelve **404**.

## Reglas

- El entorno debe ser del sistema (422).
- A `prod` con resultado `ok` exige **respaldo** y **prueba de humo** marcados (422).
- Un `ok` a `prod` publica "Versión X publicada" en la bitácora del proyecto,
  visible para el cliente. Una sola vez por despliegue.
- Sin secretos en versión, resumen ni plan de vuelta atrás (422).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.deployments import service
from app.modules.deployments.schemas import DespliegueIn, DespliegueUpdate

router = APIRouter(prefix="/deployments", tags=["deployments"])


@router.get("", response_model=None)
def listar_despliegues(
    system_id: int | None = Query(default=None),
    environment_id: int | None = Query(default=None),
    project_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return service.listar_despliegues(db, user, system_id, environment_id, project_id)


@router.get("/{deployment_id:int}", response_model=None)
def ver_despliegue(deployment_id: int, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)) -> dict:
    return service.ver_despliegue(db, user, deployment_id)


@router.post("", response_model=None, status_code=status.HTTP_201_CREATED)
def registrar_despliegue(payload: DespliegueIn, user: CurrentUser = Depends(get_current_user),
                         db: Session = Depends(get_db)) -> dict:
    return service.registrar_despliegue(db, user, payload)


@router.put("/{deployment_id:int}", response_model=None)
def editar_despliegue(deployment_id: int, payload: DespliegueUpdate, user: CurrentUser = Depends(get_current_user),
                      db: Session = Depends(get_db)) -> dict:
    return service.editar_despliegue(db, user, deployment_id, payload)


@router.delete("/{deployment_id:int}", response_model=None)
def quitar_despliegue(deployment_id: int, user: CurrentUser = Depends(get_current_user),
                      db: Session = Depends(get_db)) -> dict:
    """Solo para un registro erróneo. Devuelve JSON (no 204): el cliente HTTP del panel espera JSON.
    El avance ya publicado en la bitácora se queda: lo que el cliente vio no se reescribe en silencio."""
    return service.quitar_despliegue(db, user, deployment_id)
