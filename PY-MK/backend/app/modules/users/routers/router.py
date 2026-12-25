"""Cuentas de usuario: alta, edición, recuperación de acceso, archivo y borrado."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.rate_limit import rate_limit
from app.db.models.enums import RoleCode
from app.modules.auth.services import recovery
from app.modules.users.schemas import UserCreate, UserRead, UserUpdate
from app.modules.users.schemas.user import PasswordLinkRead
from app.modules.users.services import user_service as service

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/", response_model=list[UserRead])
def list_users(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[UserRead]:
    return service.list_users(db, current_user)


@router.post("/", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> UserRead:
    return service.create_user(db, current_user, payload)


@router.put("/{user_id}", response_model=UserRead)
def update_user(
    user_id: int,
    payload: UserUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> UserRead:
    return service.update_user(db, current_user, user_id, payload)


@router.post("/{user_id}/recovery-email", dependencies=[Depends(
    rate_limit(max_requests=15, window_seconds=900, name="admin_recovery")
)])
def send_recovery_email(
    user_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """El administrador solicita el envío. Nunca recibe el enlace por este medio."""
    return service.send_recovery_email(db, current_user, user_id)


@router.post("/{user_id}/password-link", response_model=PasswordLinkRead, status_code=status.HTTP_201_CREATED)
def create_password_link(
    user_id: int,
    response: Response,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> PasswordLinkRead:
    """Enlace de un solo uso para que la persona elija su contraseña. Anula el anterior."""
    enlace = service.create_password_link(db, current_user, user_id)
    response.headers["Cache-Control"] = "no-store"
    return enlace


@router.post("/{user_id}/archive")
def archive_user(
    user_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.archive_user(db, current_user, user_id)


@router.delete("/{user_id}")
def delete_user(
    user_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.delete_user(db, current_user, user_id)
