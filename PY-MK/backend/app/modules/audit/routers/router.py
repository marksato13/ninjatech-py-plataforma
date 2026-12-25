from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.audit.schemas import AuditLogRead
from app.modules.audit.services import audit_log_service
from app.modules.audit.services.audit_log_service import EXPORT_LIMIT

router = APIRouter(prefix="/audit-logs", tags=["audit"])


@router.get("/export")
def export_audit_logs(
    format: Literal["pdf", "xlsx"] = Query(...),
    action: str | None = None,
    entity_type: str | None = None,
    entity_id: str | None = None,
    user_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    buffer, filename, media_type = audit_log_service.export_audit_logs(
        db, current_user, format, action, entity_type, entity_id, user_id, date_from, date_to
    )
    return StreamingResponse(
        buffer,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Limit": str(EXPORT_LIMIT),
        },
    )


@router.get("/", response_model=list[AuditLogRead])
def list_audit_logs(
    limit: int | None = Query(default=None, ge=1, le=EXPORT_LIMIT),
    offset: int = Query(default=0, ge=0),
    action: str | None = None,
    entity_type: str | None = None,
    entity_id: str | None = None,
    user_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[AuditLogRead]:
    return audit_log_service.list_audit_logs(
        db, current_user, limit, offset, action, entity_type, entity_id, user_id, date_from, date_to
    )
