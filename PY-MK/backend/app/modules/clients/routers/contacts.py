from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.clients.schemas import ClientContactCreate, ClientContactRead, ClientContactUpdate
from app.modules.clients.services.contact_service import ClientContactService

router = APIRouter(prefix="/client-contacts", tags=["client-contacts"])

# El aislamiento por organización y por cliente vive en ClientContactService y
# en clients/services/tenencia.py: este router solo traduce HTTP.
_ADMINS = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("/", response_model=list[ClientContactRead])
def list_client_contacts(
    client_id: int | None = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> list[ClientContactRead]:
    return [ClientContactRead.model_validate(c) for c in ClientContactService(db, current_user).list(client_id)]


@router.post("/", response_model=ClientContactRead, status_code=status.HTTP_201_CREATED)
def create_client_contact(
    payload: ClientContactCreate,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> ClientContactRead:
    return ClientContactRead.model_validate(ClientContactService(db, current_user).create(payload))


@router.put("/{contact_id}", response_model=ClientContactRead)
def update_client_contact(
    contact_id: int,
    payload: ClientContactUpdate,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> ClientContactRead:
    return ClientContactRead.model_validate(ClientContactService(db, current_user).update(contact_id, payload))


@router.delete("/{contact_id}")
def delete_client_contact(
    contact_id: int,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    ClientContactService(db, current_user).delete(contact_id)
    return {"message": "Contact deleted"}
