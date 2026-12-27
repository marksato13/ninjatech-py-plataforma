"""Reglas de Arquitectura empresarial: modelos, elementos, relaciones y lectura del inventario."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.common.accesos import de_persona
from app.common.alcance import limitar, ve_cliente
from app.db.models.architecture import ArchitectureElement, ArchitectureModel, ArchitectureRelationship
from app.db.models.client import Client
from app.db.models.enums import RoleCode
from app.modules.architecture.schemas import (
    ElementCreate,
    ElementRead,
    ElementUpdate,
    ModelCreate,
    ModelRead,
    ModelUpdate,
    RelationshipCreate,
    RelationshipRead,
    RelationshipUpdate,
    TechnologySyncResult,
)
from app.modules.architecture.technology import is_inventory_element, sync_technology
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser


def _model(db: Session, user: CurrentUser, model_id: int, *, mutable: bool = False) -> ArchitectureModel:
    stmt = (
        select(ArchitectureModel)
        .options(selectinload(ArchitectureModel.elements), selectinload(ArchitectureModel.relationships))
        .where(ArchitectureModel.id == model_id, ArchitectureModel.organization_id == user.organization_id)
    )
    model = db.scalar(stmt.with_for_update() if mutable else stmt)
    if not model or not ve_cliente(db, user, model.client_id):
        raise HTTPException(404, "Modelo de arquitectura no encontrado")
    if mutable and model.status == "approved":
        raise HTTPException(409, "Un modelo aprobado ya no se puede cambiar")
    return model


def _commit(db: Session, user: CurrentUser, entity: object, action: str) -> None:
    db.add(entity); db.commit(); db.refresh(entity)
    AuditService(db).record(user.organization_id, action, type(entity).__name__, str(getattr(entity, "id")), user.id)


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def list_models(db: Session, current_user: CurrentUser, client_id: int | None) -> list[ModelRead]:
    stmt = select(ArchitectureModel).options(selectinload(ArchitectureModel.elements), selectinload(ArchitectureModel.relationships)).where(ArchitectureModel.organization_id == current_user.organization_id)
    stmt = limitar(stmt, current_user, ArchitectureModel.client_id)
    if client_id is not None:
        stmt = stmt.where(ArchitectureModel.client_id == client_id)
    return db.scalars(stmt).all()


def create_model(db: Session, current_user: CurrentUser, payload: ModelCreate) -> ModelRead:
    client = db.scalar(select(Client).where(Client.id == payload.client_id, Client.organization_id == current_user.organization_id))
    if not client: raise HTTPException(404, "Cliente no encontrado")
    item = ArchitectureModel(organization_id=current_user.organization_id, **payload.model_dump())
    _commit(db, current_user, item, "architecture_model.created")
    return _model(db, current_user, item.id)


def get_model(db: Session, current_user: CurrentUser, model_id: int) -> ModelRead:
    return _model(db, current_user, model_id)


def update_model(db: Session, current_user: CurrentUser, model_id: int, payload: ModelUpdate) -> ModelRead:
    item = _model(db, current_user, model_id, mutable=True)
    for key, value in payload.model_dump(exclude_unset=True).items(): setattr(item, key, value)
    _commit(db, current_user, item, "architecture_model.updated")
    return _model(db, current_user, model_id)


def delete_model(db: Session, current_user: CurrentUser, model_id: int) -> None:
    item = _model(db, current_user, model_id, mutable=True); db.delete(item); db.commit()
    AuditService(db).record(current_user.organization_id, "architecture_model.deleted", "ArchitectureModel", str(model_id), current_user.id)


def sync_model_technology(db: Session, current_user: CurrentUser, model_id: int) -> TechnologySyncResult:
    model = _model(db, current_user, model_id, mutable=True)
    if model.status != "draft":
        raise HTTPException(409, "Solo se pueden sincronizar modelos en borrador.")
    if current_user.role != RoleCode.SUPER_ADMIN.value:
        access = de_persona(db, current_user).modulos
        if any(access[code].level not in {"read", "write"} for code in ("devices", "clients", "integrations", "services")):
            raise HTTPException(403, "La sincronización requiere acceso de lectura a Dispositivos, Clientes, Integraciones y Servicios.")
    return sync_technology(db, current_user, model)


def create_element(db: Session, current_user: CurrentUser, model_id: int, payload: ElementCreate) -> ElementRead:
    if (payload.properties_json or {}).get("inventory_sync") is True:
        raise HTTPException(422, "La procedencia de inventario solo se asigna al sincronizar.")
    _model(db, current_user, model_id, mutable=True); item = ArchitectureElement(model_id=model_id, **payload.model_dump()); _commit(db, current_user, item, "architecture_element.created"); return item


def update_element(db: Session, current_user: CurrentUser, element_id: int, payload: ElementUpdate) -> ElementRead:
    item = db.get(ArchitectureElement, element_id)
    if not item: raise HTTPException(404, "Elemento de arquitectura no encontrado")
    _model(db, current_user, item.model_id, mutable=True)
    if is_inventory_element(item):
        raise HTTPException(409, "Actualiza este registro en el inventario y vuelve a sincronizar.")
    if (payload.properties_json or {}).get("inventory_sync") is True:
        raise HTTPException(422, "La procedencia de inventario solo se asigna al sincronizar.")
    for key, value in payload.model_dump(exclude_unset=True).items(): setattr(item, key, value)
    _commit(db, current_user, item, "architecture_element.updated"); return item


def delete_element(db: Session, current_user: CurrentUser, element_id: int) -> None:
    item = db.get(ArchitectureElement, element_id)
    if not item: raise HTTPException(404, "Elemento de arquitectura no encontrado")
    _model(db, current_user, item.model_id, mutable=True)
    if is_inventory_element(item):
        raise HTTPException(409, "Este registro se conserva para mantener la trazabilidad del inventario.")
    # Sus relaciones se van con él (D-25). La base ya lo hace con ON DELETE CASCADE; aquí se hace explícito
    # para que no dependa del motor y para dejar en la auditoría cuántas se quitaron.
    unidas = db.scalars(select(ArchitectureRelationship).where(
        ArchitectureRelationship.model_id == item.model_id,
        (ArchitectureRelationship.source_element_id == element_id) | (ArchitectureRelationship.target_element_id == element_id),
    )).all()
    if any(r.source_connection_id is not None for r in unidas):
        raise HTTPException(409, "Este elemento tiene relaciones del inventario y se conserva para mantener la trazabilidad.")
    for relacion in unidas:
        db.delete(relacion)
    db.delete(item); db.commit()
    AuditService(db).record(current_user.organization_id, "architecture_element.deleted", "ArchitectureElement", str(element_id),
                            current_user.id, metadata_json=json.dumps({"relationships_removed": len(unidas)}))


def create_relationship(db: Session, current_user: CurrentUser,
                        model_id: int, payload: RelationshipCreate) -> RelationshipRead:
    _model(db, current_user, model_id, mutable=True)
    endpoints = db.scalars(select(ArchitectureElement).where(ArchitectureElement.id.in_([payload.source_element_id, payload.target_element_id]), ArchitectureElement.model_id == model_id)).all()
    if len({e.id for e in endpoints}) != len({payload.source_element_id, payload.target_element_id}): raise HTTPException(400, "Los dos extremos de la relación deben ser del mismo modelo")
    item = ArchitectureRelationship(model_id=model_id, **payload.model_dump()); _commit(db, current_user, item, "architecture_relationship.created"); return item


def update_relationship(db: Session, current_user: CurrentUser,
                        relationship_id: int, payload: RelationshipUpdate) -> RelationshipRead:
    item = db.get(ArchitectureRelationship, relationship_id)
    if not item: raise HTTPException(404, "Relación de arquitectura no encontrada")
    _model(db, current_user, item.model_id, mutable=True)
    if item.source_connection_id is not None:
        raise HTTPException(409, "Actualiza este registro en el inventario y vuelve a sincronizar.")
    for key, value in payload.model_dump(exclude_unset=True).items(): setattr(item, key, value)
    _commit(db, current_user, item, "architecture_relationship.updated"); return item


def delete_relationship(db: Session, current_user: CurrentUser, relationship_id: int) -> None:
    item = db.get(ArchitectureRelationship, relationship_id)
    if not item: raise HTTPException(404, "Relación de arquitectura no encontrada")
    _model(db, current_user, item.model_id, mutable=True)
    if item.source_connection_id is not None:
        raise HTTPException(409, "Este registro se conserva para mantener la trazabilidad del inventario.")
    db.delete(item); db.commit(); AuditService(db).record(current_user.organization_id, "architecture_relationship.deleted", "ArchitectureRelationship", str(relationship_id), current_user.id)
