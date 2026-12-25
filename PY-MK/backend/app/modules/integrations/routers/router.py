"""Consolas conectadas: alta, credenciales, prueba y recogida de datos."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.integrations.schemas import (
    IntegrationCreate,
    IntegrationCredentials,
    IntegrationRead,
    IntegrationTestRequest,
    IntegrationTestResponse,
    IntegrationUpdate,
)
from app.modules.integrations.services import integration_service as service

router = APIRouter(prefix="/integrations", tags=["integrations"])


@router.get("/", response_model=list[IntegrationRead])
def list_integrations(
    client_id: int | None = None,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[IntegrationRead]:
    return service.list_integrations(db, current_user, client_id)


@router.post("/", response_model=IntegrationRead, status_code=status.HTTP_201_CREATED)
def create_integration(
    payload: IntegrationCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> IntegrationRead:
    return service.create_integration(db, current_user, payload)


@router.post("/test-connection", response_model=IntegrationTestResponse)
def test_connection(
    payload: IntegrationTestRequest,
    _: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
) -> IntegrationTestResponse:
    return service.test_connection(payload)


@router.get("/{integration_id}", response_model=IntegrationRead)
def get_integration(
    integration_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> IntegrationRead:
    return service.get_integration(db, current_user, integration_id)


@router.patch("/{integration_id}", response_model=IntegrationRead)
def update_integration(
    integration_id: int,
    payload: IntegrationUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> IntegrationRead:
    return service.update_integration(db, current_user, integration_id, payload)


@router.put("/{integration_id}/credentials", response_model=IntegrationRead)
def save_credentials(
    integration_id: int,
    payload: IntegrationCredentials,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> IntegrationRead:
    """Guarda o sustituye la credencial. No hay ruta para leerla."""
    return service.save_credentials(db, current_user, integration_id, payload)


@router.delete("/{integration_id}/credentials", response_model=IntegrationRead)
def remove_credentials(
    integration_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> IntegrationRead:
    return service.remove_credentials(db, current_user, integration_id)


@router.delete("/{integration_id}")
def delete_integration(
    integration_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.delete_integration(db, current_user, integration_id)


@router.post("/{integration_id}/collect")
def collect_integration_data(
    integration_id: int,
    background_tasks: BackgroundTasks,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.collect_integration_data(db, current_user, integration_id, background_tasks)
