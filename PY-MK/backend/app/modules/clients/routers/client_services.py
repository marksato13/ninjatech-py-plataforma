from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.clients.schemas import ClientServiceCreate, ClientServiceRead, ClientServiceUpdate
from app.modules.clients.services.contract_service import ClientContractService

router = APIRouter(prefix="/client-services", tags=["client-services"])

# El aislamiento por organización y por cliente vive en ClientContractService y
# en clients/services/tenencia.py: este router solo traduce HTTP.
_ADMINS = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("/", response_model=list[ClientServiceRead])
def list_client_services(
    client_id: int | None = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> list[ClientServiceRead]:
    return [ClientServiceRead.model_validate(c) for c in ClientContractService(db, current_user).list(client_id)]


@router.post("/", response_model=ClientServiceRead, status_code=status.HTTP_201_CREATED)
def create_client_service(
    payload: ClientServiceCreate,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> ClientServiceRead:
    return ClientServiceRead.model_validate(ClientContractService(db, current_user).create(payload))


@router.patch("/{cs_id}", response_model=ClientServiceRead)
def update_client_service(
    cs_id: int,
    payload: ClientServiceUpdate,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> ClientServiceRead:
    return ClientServiceRead.model_validate(ClientContractService(db, current_user).update(cs_id, payload))


@router.delete("/{cs_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_client_service(
    cs_id: int,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> None:
    ClientContractService(db, current_user).delete(cs_id)
