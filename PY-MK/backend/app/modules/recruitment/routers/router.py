"""Postulaciones: el formulario público y su seguimiento por el equipo."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.rate_limit import rate_limit
from app.db.models.enums import JobApplicationStatus, RoleCode
from app.modules.recruitment.schemas import (
    ApplicationAssignmentCreate,
    ApplicationAssignmentRead,
    ApplicationAttachmentCreate,
    ApplicationAttachmentRead,
    ApplicationEventRead,
    ApplicationNoteCreate,
    ApplicationNoteRead,
    ApplicationReviewCreate,
    ApplicationReviewRead,
    JobApplicationCreate,
    JobApplicationListItem,
    JobApplicationRead,
    JobApplicationStatusResult,
    JobApplicationUpdate,
)
from app.modules.recruitment.services import application_service as service

router = APIRouter(prefix="/job-applications", tags=["job-applications"])

# 15-P-05 — Unico endpoint sin autenticacion de toda la API.
# 5 postulaciones por hora y por IP: holgado para una persona que se
# equivoca y reintenta, inutil para inundar la tabla.
# Ver el alcance real del limitador en app/common/rate_limit.py.
public_application_limit = rate_limit(
    max_requests=5, window_seconds=3600, name="job-application"
)


@router.get("/", response_model=list[JobApplicationListItem])
def list_job_applications(
    status_filter: JobApplicationStatus | None = Query(default=None, alias="status"),
    desired_role: str | None = Query(default=None),
    reviewer_id: int | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[JobApplicationListItem]:
    return service.list_job_applications(db, current_user, status_filter, desired_role, reviewer_id, date_from, date_to)


@router.post(
    "/",
    response_model=JobApplicationRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(public_application_limit)],
)
def create_job_application(
    payload: JobApplicationCreate, db: Session = Depends(get_db)
) -> JobApplicationRead:
    return service.create_job_application(db, payload)


@router.get("/{application_id}", response_model=JobApplicationRead)
def get_job_application(
    application_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> JobApplicationRead:
    return service.get_job_application(db, current_user, application_id)


@router.patch("/{application_id}", response_model=JobApplicationStatusResult)
def update_job_application_status(
    application_id: int,
    payload: JobApplicationUpdate,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> JobApplicationStatusResult:
    return service.update_job_application_status(db, current_user, application_id, payload)


@router.post(
    "/{application_id}/assign",
    response_model=ApplicationAssignmentRead,
    status_code=status.HTTP_201_CREATED,
)
def assign_application_reviewer(
    application_id: int,
    payload: ApplicationAssignmentCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ApplicationAssignmentRead:
    return service.assign_application_reviewer(db, current_user, application_id, payload)


@router.get(
    "/{application_id}/assignments", response_model=list[ApplicationAssignmentRead]
)
def list_application_assignments(
    application_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ApplicationAssignmentRead]:
    return service.list_application_assignments(db, current_user, application_id)


@router.delete(
    "/{application_id}/assignments/{reviewer_user_id}", response_model=list[ApplicationAssignmentRead]
)
def remove_application_reviewer(
    application_id: int,
    reviewer_user_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[ApplicationAssignmentRead]:
    """D-26: retira el acceso del revisor. Sus notas y evaluaciones se quedan. Devuelve los que siguen."""
    return service.remove_application_reviewer(db, current_user, application_id, reviewer_user_id)


@router.post(
    "/{application_id}/reviews",
    response_model=ApplicationReviewRead,
    status_code=status.HTTP_201_CREATED,
)
def create_application_review(
    application_id: int,
    payload: ApplicationReviewCreate,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> ApplicationReviewRead:
    return service.create_application_review(db, current_user, application_id, payload)


@router.get("/{application_id}/reviews", response_model=list[ApplicationReviewRead])
def list_application_reviews(
    application_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ApplicationReviewRead]:
    return service.list_application_reviews(db, current_user, application_id)


@router.post(
    "/{application_id}/notes",
    response_model=ApplicationNoteRead,
    status_code=status.HTTP_201_CREATED,
)
def create_application_note(
    application_id: int,
    payload: ApplicationNoteCreate,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> ApplicationNoteRead:
    return service.create_application_note(db, current_user, application_id, payload)


@router.get("/{application_id}/notes", response_model=list[ApplicationNoteRead])
def list_application_notes(
    application_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ApplicationNoteRead]:
    return service.list_application_notes(db, current_user, application_id)


@router.post(
    "/{application_id}/attachments",
    response_model=ApplicationAttachmentRead,
    status_code=status.HTTP_201_CREATED,
)
def create_application_attachment(
    application_id: int,
    payload: ApplicationAttachmentCreate,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> ApplicationAttachmentRead:
    return service.create_application_attachment(db, current_user, application_id, payload)


@router.post(
    "/{application_id}/attachments/upload",
    response_model=ApplicationAttachmentRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_application_attachment(
    application_id: int,
    file: UploadFile = File(...),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> ApplicationAttachmentRead:
    return await service.upload_application_attachment(db, current_user, application_id, file)


@router.get("/{application_id}/attachments/{attachment_id}/download")
def download_application_attachment(
    application_id: int,
    attachment_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> FileResponse:
    return service.download_application_attachment(db, current_user, application_id, attachment_id)


@router.get(
    "/{application_id}/attachments", response_model=list[ApplicationAttachmentRead]
)
def list_application_attachments(
    application_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ApplicationAttachmentRead]:
    return service.list_application_attachments(db, current_user, application_id)


@router.get("/{application_id}/timeline", response_model=list[ApplicationEventRead])
def list_application_timeline(
    application_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ApplicationEventRead]:
    return service.list_application_timeline(db, current_user, application_id)
