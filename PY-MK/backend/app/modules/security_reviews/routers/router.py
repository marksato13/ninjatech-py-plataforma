"""Revisiones de seguridad: hallazgos, recomendaciones, adjuntos y exportación."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import FindingSeverity, RoleCode
from app.modules.security_reviews.schemas import (
    AttachmentCreate,
    AttachmentRead,
    ChecklistItemCreate,
    ChecklistItemRead,
    FindingCreate,
    FindingRead,
    FindingUpdate,
    RecommendationCreate,
    RecommendationRead,
    SecurityReviewCreate,
    SecurityReviewDetail,
    SecurityReviewRead,
    SecurityReviewUpdate,
)
from app.modules.security_reviews.services import security_review_service as service

router = APIRouter(prefix="/security-reviews", tags=["security-reviews"])


@router.get("/", response_model=list[SecurityReviewRead])
def list_reviews(
    client_id: int | None = None,
    integration_id: int | None = None,
    status: str | None = None,
    severity: FindingSeverity | None = None,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[SecurityReviewRead]:
    return service.list_reviews(db, current_user, client_id, integration_id, status, severity)


@router.post("/", response_model=SecurityReviewRead, status_code=status.HTTP_201_CREATED)
def create_review(
    payload: SecurityReviewCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> SecurityReviewRead:
    return service.create_review(db, current_user, payload)


# Ruta fija: va antes de /{review_id} (RF-17).
@router.get("/export-xlsx")
def export_reviews_xlsx(
    client_id: int | None = None,
    review_status: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    return service.export_reviews_xlsx(db, current_user, client_id, review_status, date_from, date_to)


@router.get("/{review_id}/pdf")
def export_review_pdf(
    review_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    return service.export_review_pdf(db, current_user, review_id)


@router.get("/{review_id}", response_model=SecurityReviewDetail)
def get_review(
    review_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> SecurityReviewDetail:
    return service.get_review(db, current_user, review_id)


@router.delete("/{review_id}")
def delete_review(
    review_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.delete_review(db, current_user, review_id)


@router.patch("/{review_id}", response_model=SecurityReviewRead)
def update_review(
    review_id: int,
    payload: SecurityReviewUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> SecurityReviewRead:
    return service.update_review(db, current_user, review_id, payload)


@router.post("/{review_id}/checklist", response_model=ChecklistItemRead, status_code=status.HTTP_201_CREATED)
def add_checklist_item(
    review_id: int,
    payload: ChecklistItemCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> ChecklistItemRead:
    return service.add_checklist_item(db, current_user, review_id, payload)


@router.post("/{review_id}/findings", response_model=FindingRead, status_code=status.HTTP_201_CREATED)
def add_finding(
    review_id: int,
    payload: FindingCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> FindingRead:
    return service.add_finding(db, current_user, review_id, payload)


@router.patch("/findings/{finding_id}", response_model=FindingRead)
def update_finding(
    finding_id: int,
    payload: FindingUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> FindingRead:
    return service.update_finding(db, current_user, finding_id, payload)


@router.post("/{review_id}/recommendations", response_model=RecommendationRead, status_code=status.HTTP_201_CREATED)
def add_recommendation(
    review_id: int,
    payload: RecommendationCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> RecommendationRead:
    return service.add_recommendation(db, current_user, review_id, payload)


@router.post("/{review_id}/attachments", response_model=AttachmentRead, status_code=status.HTTP_201_CREATED)
def add_attachment(
    review_id: int,
    payload: AttachmentCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> AttachmentRead:
    return service.add_attachment(db, current_user, review_id, payload)
