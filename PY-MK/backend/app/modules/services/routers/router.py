"""Servicios que se ofrecen y solicitudes que llegan."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user_optional, require_roles
from app.common.deps.database import get_db
from app.common.rate_limit import rate_limit
from app.db.models.enums import RoleCode
from app.modules.services.schemas import (
    ServiceArea,
    ServiceCreate,
    ServiceRead,
    ServiceRequestConvert,
    ServiceRequestCreate,
    ServiceRequestRead,
    ServiceRequestUpdate,
)
from app.modules.services.services import catalog_service as service

router = APIRouter(prefix="/services", tags=["services"])

# Auditoria 2026-11-25 (B3): formulario publico sin sesion.
public_request_limit = rate_limit(max_requests=5, window_seconds=3600, name="service-request")


@router.get("/", response_model=list[ServiceRead])
def list_services(
    current_user: CurrentUser | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> list[ServiceRead]:
    """Catalogo de servicios.

    - Staff: todos los de su organizacion, tambien inactivos (los administra).
    - Cliente: los activos y publicos de su organizacion.
    - Sin sesion (sitio web): solo los activos y publicos.
    """
    return service.list_services(db, current_user)


@router.post("/", response_model=ServiceRead, status_code=status.HTTP_201_CREATED)
def create_service(
    payload: ServiceCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ServiceRead:
    return service.create_service(db, current_user, payload)


@router.patch("/{service_id}/area", response_model=ServiceRead)
def assign_service_area(
    service_id: int,
    payload: ServiceArea,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)),
    db: Session = Depends(get_db),
) -> ServiceRead:
    """Completa un servicio sin área sin reclasificar los que ya se utilizan."""
    return service.assign_service_area(db, current_user, service_id, payload)


@router.delete("/{service_id}")
def delete_service(
    service_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.delete_service(db, current_user, service_id)


@router.get("/requests", response_model=list[ServiceRequestRead])
def list_service_requests(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.CLIENT.value)
    ),
    db: Session = Depends(get_db),
) -> list[ServiceRequestRead]:
    return service.list_service_requests(db, current_user)


@router.post(
    "/requests",
    response_model=ServiceRequestRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(public_request_limit)],
)
def create_service_request(
    payload: ServiceRequestCreate,
    db: Session = Depends(get_db),
    current_user: CurrentUser | None = Depends(get_current_user_optional),
) -> ServiceRequestRead:
    return service.create_service_request(db, current_user, payload)


@router.patch("/requests/{request_id}", response_model=ServiceRequestRead)
def update_service_request(
    request_id: int,
    payload: ServiceRequestUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ServiceRequestRead:
    return service.update_service_request(db, current_user, request_id, payload)


@router.post(
    "/requests/{request_id}/convert",
    response_model=ServiceRequestRead,
    status_code=status.HTTP_201_CREATED,
)
def convert_service_request(
    request_id: int,
    payload: ServiceRequestConvert,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ServiceRequestRead:
    """Solicitud aprobada -> proyecto (auditoria funcional A6).

    Cierra el embudo lead -> cliente -> solicitud -> proyecto: crea el proyecto con
    el servicio y el area de la solicitud, la enlaza y la cierra. Igual que el alta
    manual de proyectos: sin colaboradores el proyecto nace en `planning`.
    """
    return service.convert_service_request(db, current_user, request_id, payload)
