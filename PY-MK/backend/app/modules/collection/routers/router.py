from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.collection.schemas import SnapshotRead
from app.modules.collection.services import collection_service

router = APIRouter(prefix="/collection", tags=["collection"])


@router.get("/snapshots", response_model=list[SnapshotRead])
def list_snapshots(
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[SnapshotRead]:
    return collection_service.list_snapshots(db, current_user)
