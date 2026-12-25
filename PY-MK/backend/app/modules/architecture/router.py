
from fastapi import APIRouter, Depends, status
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.architecture import service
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

router = APIRouter(prefix="/architecture", tags=["architecture"])

READ_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
WRITE_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("/models", response_model=list[ModelRead])
def list_models(client_id: int | None = None, current_user: CurrentUser = Depends(require_roles(*READ_ROLES)), db: Session = Depends(get_db)):
    return service.list_models(db, current_user, client_id)


@router.post("/models", response_model=ModelRead, status_code=status.HTTP_201_CREATED)
def create_model(payload: ModelCreate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.create_model(db, current_user, payload)


@router.get("/models/{model_id}", response_model=ModelRead)
def get_model(model_id: int, current_user: CurrentUser = Depends(require_roles(*READ_ROLES)), db: Session = Depends(get_db)):
    return service.get_model(db, current_user, model_id)


@router.put("/models/{model_id}", response_model=ModelRead)
def update_model(model_id: int, payload: ModelUpdate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.update_model(db, current_user, model_id, payload)


@router.delete("/models/{model_id}", status_code=204)
def delete_model(model_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.delete_model(db, current_user, model_id)


@router.post("/models/{model_id}/sync-technology", response_model=TechnologySyncResult)
def sync_model_technology(
    model_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)
):
    return service.sync_model_technology(db, current_user, model_id)


@router.post("/models/{model_id}/elements", response_model=ElementRead, status_code=201)
def create_element(model_id: int, payload: ElementCreate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.create_element(db, current_user, model_id, payload)


@router.put("/elements/{element_id}", response_model=ElementRead)
def update_element(element_id: int, payload: ElementUpdate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.update_element(db, current_user, element_id, payload)


@router.delete("/elements/{element_id}", status_code=204)
def delete_element(element_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.delete_element(db, current_user, element_id)


@router.post("/models/{model_id}/relationships", response_model=RelationshipRead, status_code=201)
def create_relationship(model_id: int, payload: RelationshipCreate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.create_relationship(db, current_user, model_id, payload)


@router.put("/relationships/{relationship_id}", response_model=RelationshipRead)
def update_relationship(relationship_id: int, payload: RelationshipUpdate, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.update_relationship(db, current_user, relationship_id, payload)


@router.delete("/relationships/{relationship_id}", status_code=204)
def delete_relationship(relationship_id: int, current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    return service.delete_relationship(db, current_user, relationship_id)
