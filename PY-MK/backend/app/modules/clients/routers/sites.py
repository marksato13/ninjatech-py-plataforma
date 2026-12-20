from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.clients.schemas import ClientSiteCreate, ClientSiteRead, ClientSiteUpdate
from app.modules.clients.services.site_service import ClientSiteService

router = APIRouter(prefix="/client-sites", tags=["client-sites"])

# El aislamiento por organización y por cliente vive en ClientSiteService y en
# clients/services/tenencia.py: este router solo traduce HTTP.
_ADMINS = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("/", response_model=list[ClientSiteRead])
def list_client_sites(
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
) -> list[ClientSiteRead]:
    return [ClientSiteRead.model_validate(s) for s in ClientSiteService(db, current_user).list(client_id)]


@router.post("/", response_model=ClientSiteRead, status_code=status.HTTP_201_CREATED)
def create_client_site(
    payload: ClientSiteCreate,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> ClientSiteRead:
    return ClientSiteRead.model_validate(ClientSiteService(db, current_user).create(payload))


@router.put("/{site_id}", response_model=ClientSiteRead)
def update_client_site(
    site_id: int,
    payload: ClientSiteUpdate,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> ClientSiteRead:
    return ClientSiteRead.model_validate(ClientSiteService(db, current_user).update(site_id, payload))


@router.delete("/{site_id}")
def delete_client_site(
    site_id: int,
    current_user: CurrentUser = Depends(_ADMINS),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    ClientSiteService(db, current_user).delete(site_id)
    return {"message": "Site deleted"}
