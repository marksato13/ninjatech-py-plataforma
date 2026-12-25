
from fastapi import APIRouter, Depends, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session


from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.modulos_persona import exigir_destino
from app.db.models.enums import RoleCode
from app.modules.clients.schemas import (
    ClientAccessCandidate,
    ClientAccessCreate,
    ClientAccessRead,
    ClientCreate,
    ClientRead,
    ClientUpdate,
)
from app.modules.clients.services import client_list_service
from app.modules.clients.services.client_service import ClientService

router = APIRouter(prefix="/clients", tags=["clients"])


@router.get("/export-xlsx")
def export_clients_xlsx(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    buffer, filename = client_list_service.export_clients_xlsx(db, current_user)
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/", response_model=list[ClientRead])
def list_clients(
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ClientRead]:
    return client_list_service.list_clients(db, current_user)


@router.post("/", response_model=ClientRead, status_code=status.HTTP_201_CREATED)
def create_client(
    payload: ClientCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ClientRead:
    return ClientRead.model_validate(ClientService(db, current_user).create(payload))


@router.get("/{client_id}", response_model=ClientRead)
def get_client(
    client_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> ClientRead:
    return ClientRead.model_validate(ClientService(db, current_user).get_or_404(client_id))


@router.put("/{client_id}", response_model=ClientRead)
def update_client(
    client_id: int,
    payload: ClientUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ClientRead:
    return ClientRead.model_validate(ClientService(db, current_user).update(client_id, payload))


@router.get("/{client_id}/access", response_model=list[ClientAccessRead])
def list_client_access(
    client_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[ClientAccessRead]:
    exigir_destino(db, current_user, "users")
    return ClientService(db, current_user).list_access(client_id)


@router.get("/{client_id}/access/candidates", response_model=list[ClientAccessCandidate])
def list_client_access_candidates(
    client_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[ClientAccessCandidate]:
    exigir_destino(db, current_user, "users")
    return ClientService(db, current_user).list_access_candidates(client_id)


@router.post(
    "/{client_id}/access",
    response_model=ClientAccessRead,
    status_code=status.HTTP_201_CREATED,
)
def grant_client_access(
    client_id: int,
    payload: ClientAccessCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ClientAccessRead:
    exigir_destino(db, current_user, "users", editar=True)
    return ClientService(db, current_user).grant_access(client_id, payload)


@router.delete("/{client_id}/access/{user_id}")
def revoke_client_access(
    client_id: int,
    user_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    exigir_destino(db, current_user, "users", editar=True)
    ClientService(db, current_user).revoke_access(client_id, user_id)
    return {"message": "Acceso retirado"}


@router.delete("/{client_id}")
def delete_client(
    client_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    ClientService(db, current_user).delete(client_id)
    return {"message": "Client deleted"}
