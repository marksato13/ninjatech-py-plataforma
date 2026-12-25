"""Reglas de las consolas: quién las ve, sus credenciales y la recogida de datos."""

from __future__ import annotations

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.alcance import clientes_visibles, ve_integracion
from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.enums import RoleCode
from app.db.models.integration import Integration
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.collection.services.collection_service import CollectionService
from app.modules.integrations.schemas import (
    IntegrationCreate,
    IntegrationCredentials,
    IntegrationRead,
    IntegrationTestRequest,
    IntegrationTestResponse,
    IntegrationUpdate,
)
from app.modules.integrations.services.connectors import simulate_connector_test
from app.modules.integrations.services.credenciales import CredencialesNoDisponibles, cifrar


def _auditar_credenciales(db: Session, user: CurrentUser, integration_id: int, accion: str) -> None:
    AuditService(db).record(
        user.organization_id, f"integration.credentials_{accion}", "integrations", str(integration_id), user.id,
    )


def list_integrations(
    db: Session,
    current_user: CurrentUser,
    client_id: int | None,
) -> list[IntegrationRead]:
    if current_user.role == RoleCode.CLIENT.value:
        profile = db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == current_user.id)
        )
        if not profile:
            return []
        stmt = select(Integration).where(Integration.client_id == profile.client_id)
    else:
        stmt = select(Integration).where(
            Integration.organization_id == current_user.organization_id
        )
        if current_user.role == RoleCode.COLLABORATOR.value:
            stmt = stmt.where(Integration.client_id.in_(clientes_visibles(current_user)))
        if client_id:
            stmt = stmt.where(Integration.client_id == client_id)
    return [IntegrationRead.model_validate(item) for item in db.scalars(stmt).all()]


def create_integration(
    db: Session,
    current_user: CurrentUser,
    payload: IntegrationCreate,
) -> IntegrationRead:
    if payload.organization_id != current_user.organization_id:
        raise HTTPException(status_code=403, detail="No tienes acceso a esa organización")

    # Regla 2 (doc 30): client_id obligatorio y debe pertenecer a la misma org
    client = db.get(Client, payload.client_id)
    if not client or client.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")

    integration = Integration(**payload.model_dump())
    db.add(integration)
    db.commit()
    db.refresh(integration)
    AuditService(db).record(
        current_user.organization_id,
        "integration.created",
        "integrations",
        str(integration.id),
        current_user.id,
    )
    return IntegrationRead.model_validate(integration)


def test_connection(payload: IntegrationTestRequest) -> IntegrationTestResponse:
    result = simulate_connector_test(payload.connector_type, payload.base_url)
    return IntegrationTestResponse(
        connector_type=payload.connector_type,
        reachable=bool(result["reachable"]),
        message=str(result["message"]),
    )


def get_integration(db: Session, current_user: CurrentUser, integration_id: int) -> IntegrationRead:
    integration = Repository(db).get_by_id(Integration, integration_id)
    if not integration:
        raise HTTPException(status_code=404, detail="Consola no encontrada")

    # CLIENT solo puede ver integraciones de su propio cliente
    if current_user.role == RoleCode.CLIENT.value:
        profile = db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == current_user.id)
        )
        if not profile or integration.client_id != profile.client_id:
            raise HTTPException(status_code=404, detail="Consola no encontrada")
    elif not ve_integracion(db, current_user, integration_id):
        raise HTTPException(status_code=404, detail="Consola no encontrada")

    return IntegrationRead.model_validate(integration)


def update_integration(
    db: Session,
    current_user: CurrentUser,
    integration_id: int,
    payload: IntegrationUpdate,
) -> IntegrationRead:
    integration = Repository(db).get_by_id(Integration, integration_id)
    if not integration or integration.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Consola no encontrada")

    cambios = payload.model_dump(exclude_unset=True)
    # La credencial se dio para una dirección concreta: no se envía a otra.
    retirar = integration.credentials_encrypted is not None and (
        cambios.get("base_url", integration.base_url) != integration.base_url
    )
    for field, value in cambios.items():
        setattr(integration, field, value)
    if retirar:
        integration.credentials_encrypted = integration.credentials_updated_at = None

    db.add(integration)
    db.commit()
    db.refresh(integration)
    if retirar:
        _auditar_credenciales(db, current_user, integration_id, "removed")
    AuditService(db).record(
        current_user.organization_id,
        "integration.updated",
        "integrations",
        str(integration.id),
        current_user.id,
    )
    # effective_status y is_license_expired se recalculan en el model_validator de IntegrationRead
    return IntegrationRead.model_validate(integration)


def save_credentials(
    db: Session,
    current_user: CurrentUser,
    integration_id: int,
    payload: IntegrationCredentials,
) -> IntegrationRead:
    integration = Repository(db).get_by_id(Integration, integration_id)
    if not integration or integration.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Consola no encontrada")
    try:
        integration.credentials_encrypted = cifrar(
            integration.id, (payload.username or "").strip() or None, payload.secret.get_secret_value()
        )
    except CredencialesNoDisponibles:
        raise HTTPException(
            status_code=503, detail="El servidor no tiene una clave de cifrado válida. No se guardó nada."
        ) from None
    integration.credentials_updated_at = utcnow()
    _auditar_credenciales(db, current_user, integration_id, "saved")
    db.refresh(integration)
    return IntegrationRead.model_validate(integration)


def remove_credentials(
    db: Session,
    current_user: CurrentUser,
    integration_id: int,
) -> IntegrationRead:
    integration = Repository(db).get_by_id(Integration, integration_id)
    if not integration or integration.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Consola no encontrada")
    if integration.credentials_encrypted is not None:
        integration.credentials_encrypted = integration.credentials_updated_at = None
        _auditar_credenciales(db, current_user, integration_id, "removed")
        db.refresh(integration)
    return IntegrationRead.model_validate(integration)


def delete_integration(
    db: Session,
    current_user: CurrentUser,
    integration_id: int,
) -> dict[str, str]:
    integration = Repository(db).get_by_id(Integration, integration_id)
    if not integration:
        raise HTTPException(status_code=404, detail="Consola no encontrada")
    if integration.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Consola no encontrada")
    db.delete(integration)
    db.commit()
    AuditService(db).record(
        current_user.organization_id,
        "integration.deleted",
        "integrations",
        str(integration_id),
        current_user.id,
    )
    return {"message": "Integration deleted"}


def collect_integration_data(
    db: Session,
    current_user: CurrentUser,
    integration_id: int,
    background_tasks: BackgroundTasks,
) -> dict[str, str]:
    integration = Repository(db).get_by_id(Integration, integration_id)
    if not integration:
        raise HTTPException(status_code=404, detail="Consola no encontrada")
    if not ve_integracion(db, current_user, integration_id):
        raise HTTPException(status_code=404, detail="Consola no encontrada")

    result = simulate_connector_test(integration.connector_type, integration.base_url)
    integration.status = "connected" if result["reachable"] else "error"
    integration.last_sync_at = utcnow()
    db.add(integration)
    db.commit()
    db.refresh(integration)

    if not result["reachable"]:
        return {
            "message": "Collection skipped: connector unreachable",
            "status": integration.status,
        }

    background_tasks.add_task(
        CollectionService(db).register_collection_result, integration, result
    )
    return {"message": "Collection scheduled", "status": integration.status}
