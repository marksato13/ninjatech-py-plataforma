from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.common.accesos import de_persona
from app.common.alcance import limitar, ve_cliente
from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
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

router = APIRouter(prefix="/architecture", tags=["architecture"])
READ_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
WRITE_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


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


@router.get("/models", response_model=list[ModelRead])
def list_models(client_id: int | None = None, current_user: CurrentUser = Depends(require_roles(*READ_ROLES)), db: Session = Depends(get_db)):
    stmt = select(ArchitectureModel).options(selectinload(ArchitectureModel.elements), selectinload(ArchitectureModel.relationships)).where(ArchitectureModel.organization_id == current_user.organization_id)
    stmt = limitar(stmt, current_user, ArchitectureModel.client_id)
    if client_id is not None:
        stmt = stmt.where(ArchitectureModel.client_id == client_id)
    return db.scalars(stmt).all()


@router.post("/models", response_model=ModelRead, status_code=status.HTTP_201_CREATED)
def create_model(payload: ModelCreate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    client = db.scalar(select(Client).where(Client.id == payload.client_id, Client.organization_id == current_user.organization_id))
    if not client: raise HTTPException(404, "Cliente no encontrado")
    item = ArchitectureModel(organization_id=current_user.organization_id, **payload.model_dump())
    _commit(db, current_user, item, "architecture_model.created")
    return _model(db, current_user, item.id)


@router.get("/models/{model_id}", response_model=ModelRead)
def get_model(model_id: int, current_user: CurrentUser = Depends(require_roles(*READ_ROLES)), db: Session = Depends(get_db)):
    return _model(db, current_user, model_id)


@router.put("/models/{model_id}", response_model=ModelRead)
def update_model(model_id: int, payload: ModelUpdate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    item = _model(db, current_user, model_id, mutable=True)
    for key, value in payload.model_dump(exclude_unset=True).items(): setattr(item, key, value)
    _commit(db, current_user, item, "architecture_model.updated")
    return _model(db, current_user, model_id)


@router.delete("/models/{model_id}", status_code=204)
def delete_model(model_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    item = _model(db, current_user, model_id, mutable=True); db.delete(item); db.commit()
    AuditService(db).record(current_user.organization_id, "architecture_model.deleted", "ArchitectureModel", str(model_id), current_user.id)


@router.post("/models/{model_id}/sync-technology", response_model=TechnologySyncResult)
def sync_model_technology(
    model_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)
):
    model = _model(db, current_user, model_id, mutable=True)
    if model.status != "draft":
        raise HTTPException(409, "Solo se pueden sincronizar modelos en borrador.")
    if current_user.role != RoleCode.SUPER_ADMIN.value:
        access = de_persona(db, current_user).modulos
        if any(access[code].level not in {"read", "write"} for code in ("devices", "clients", "integrations", "services")):
            raise HTTPException(403, "La sincronización requiere acceso de lectura a Dispositivos, Clientes, Integraciones y Servicios.")
    return sync_technology(db, current_user, model)


@router.post("/models/{model_id}/elements", response_model=ElementRead, status_code=201)
def create_element(model_id: int, payload: ElementCreate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    if (payload.properties_json or {}).get("inventory_sync") is True:
        raise HTTPException(422, "La procedencia de inventario solo se asigna al sincronizar.")
    _model(db, current_user, model_id, mutable=True); item = ArchitectureElement(model_id=model_id, **payload.model_dump()); _commit(db, current_user, item, "architecture_element.created"); return item


@router.put("/elements/{element_id}", response_model=ElementRead)
def update_element(element_id: int, payload: ElementUpdate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    item = db.get(ArchitectureElement, element_id)
    if not item: raise HTTPException(404, "Elemento de arquitectura no encontrado")
    _model(db, current_user, item.model_id, mutable=True)
    if is_inventory_element(item):
        raise HTTPException(409, "Actualiza este registro en el inventario y vuelve a sincronizar.")
    if (payload.properties_json or {}).get("inventory_sync") is True:
        raise HTTPException(422, "La procedencia de inventario solo se asigna al sincronizar.")
    for key, value in payload.model_dump(exclude_unset=True).items(): setattr(item, key, value)
    _commit(db, current_user, item, "architecture_element.updated"); return item


@router.delete("/elements/{element_id}", status_code=204)
def delete_element(element_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    item = db.get(ArchitectureElement, element_id)
    if not item: raise HTTPException(404, "Elemento de arquitectura no encontrado")
    _model(db, current_user, item.model_id, mutable=True)
    if is_inventory_element(item):
        raise HTTPException(409, "Este registro se conserva para mantener la trazabilidad del inventario.")
    db.delete(item); db.commit(); AuditService(db).record(current_user.organization_id, "architecture_element.deleted", "ArchitectureElement", str(element_id), current_user.id)


@router.post("/models/{model_id}/relationships", response_model=RelationshipRead, status_code=201)
def create_relationship(model_id: int, payload: RelationshipCreate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    _model(db, current_user, model_id, mutable=True)
    endpoints = db.scalars(select(ArchitectureElement).where(ArchitectureElement.id.in_([payload.source_element_id, payload.target_element_id]), ArchitectureElement.model_id == model_id)).all()
    if len({e.id for e in endpoints}) != len({payload.source_element_id, payload.target_element_id}): raise HTTPException(400, "Los dos extremos de la relación deben ser del mismo modelo")
    item = ArchitectureRelationship(model_id=model_id, **payload.model_dump()); _commit(db, current_user, item, "architecture_relationship.created"); return item


@router.put("/relationships/{relationship_id}", response_model=RelationshipRead)
def update_relationship(relationship_id: int, payload: RelationshipUpdate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    item = db.get(ArchitectureRelationship, relationship_id)
    if not item: raise HTTPException(404, "Relación de arquitectura no encontrada")
    _model(db, current_user, item.model_id, mutable=True)
    if item.source_connection_id is not None:
        raise HTTPException(409, "Actualiza este registro en el inventario y vuelve a sincronizar.")
    for key, value in payload.model_dump(exclude_unset=True).items(): setattr(item, key, value)
    _commit(db, current_user, item, "architecture_relationship.updated"); return item


@router.delete("/relationships/{relationship_id}", status_code=204)
def delete_relationship(relationship_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    item = db.get(ArchitectureRelationship, relationship_id)
    if not item: raise HTTPException(404, "Relación de arquitectura no encontrada")
    _model(db, current_user, item.model_id, mutable=True)
    if item.source_connection_id is not None:
        raise HTTPException(409, "Este registro se conserva para mantener la trazabilidad del inventario.")
    db.delete(item); db.commit(); AuditService(db).record(current_user.organization_id, "architecture_relationship.deleted", "ArchitectureRelationship", str(relationship_id), current_user.id)
