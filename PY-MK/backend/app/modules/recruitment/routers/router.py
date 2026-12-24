import json
from datetime import date, datetime, time

from app.core.time_utils import utcnow

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.email import avisar_postulacion_nueva, send_candidate_status
from app.common.filtro_lineas import limite
from app.common.rate_limit import rate_limit
from app.common.storage import DOCUMENT_TYPES, storage
from app.db.models.application_assignment import ApplicationAssignment
from app.db.models.application_attachment import ApplicationAttachment
from app.db.models.application_event import ApplicationEvent
from app.db.models.application_note import ApplicationNote
from app.db.models.application_review import ApplicationReview
from app.db.models.enums import (
    ApplicationRecommendation,
    JobApplicationStatus,
    RoleCode,
)
from app.db.models.job_application import JobApplication
from app.db.models.organization import Organization
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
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
from app.modules.recruitment.services import HiringService

router = APIRouter(prefix="/job-applications", tags=["job-applications"])


def _get_application(
    db: Session, application_id: int, current_user: CurrentUser, *, lock: bool = False
) -> JobApplication:
    stmt = select(JobApplication).where(
        JobApplication.id == application_id,
        JobApplication.organization_id == current_user.organization_id,
    )
    # Serializar las transiciones para que dos confirmaciones no disparen dos avisos.
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    application = db.scalar(stmt)
    if not application:
        raise HTTPException(status_code=404, detail="Postulación no encontrada")
    return application


def _ensure_application_access(
    db: Session, application_id: int, current_user: CurrentUser, *, lock: bool = False
) -> JobApplication:
    application = _get_application(db, application_id, current_user, lock=lock)
    if current_user.role in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        return application

    assignment = db.scalar(
        select(ApplicationAssignment).where(
            ApplicationAssignment.application_id == application_id,
            ApplicationAssignment.reviewer_user_id == current_user.id,
        )
    )
    if not assignment:
        raise HTTPException(status_code=404, detail="Postulación no encontrada")
    return application


def _record_application_event(
    db: Session, application_id: int, event_type: str, payload: dict[str, object]
) -> None:
    event = ApplicationEvent(
        application_id=application_id,
        event_type=event_type,
        payload_json=json.dumps(payload, ensure_ascii=True),
    )
    db.add(event)


def _record_audit_log(
    db: Session,
    current_user: CurrentUser,
    action: str,
    application_id: int,
    metadata: dict[str, object],
) -> None:
    AuditService(db).record(
        organization_id=current_user.organization_id,
        action=action,
        entity_type="job_application",
        entity_id=str(application_id),
        user_id=current_user.id,
        metadata_json=json.dumps(metadata, ensure_ascii=True),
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
    if current_user.role == RoleCode.COLLABORATOR.value:
        stmt = (
            select(JobApplication)
            .join(
                ApplicationAssignment,
                ApplicationAssignment.application_id == JobApplication.id,
            )
            .where(ApplicationAssignment.reviewer_user_id == current_user.id)
            .distinct()
        )
    else:
        stmt = select(JobApplication)
        if reviewer_id is not None:
            stmt = (
                stmt.join(
                    ApplicationAssignment,
                    ApplicationAssignment.application_id == JobApplication.id,
                )
                .where(ApplicationAssignment.reviewer_user_id == reviewer_id)
                .distinct()
            )

    stmt = stmt.where(JobApplication.organization_id == current_user.organization_id)
    if status_filter is not None:
        stmt = stmt.where(JobApplication.status == status_filter)
    if desired_role:
        stmt = stmt.where(JobApplication.desired_role == desired_role)
    if date_from is not None:
        stmt = stmt.where(
            JobApplication.created_at >= datetime.combine(date_from, time.min)
        )
    if date_to is not None:
        stmt = stmt.where(
            JobApplication.created_at <= datetime.combine(date_to, time.max)
        )

    review_summary = (
        select(
            ApplicationReview.application_id,
            func.count(ApplicationReview.id).label("review_count"),
            func.round(func.avg(ApplicationReview.score), 1).label("average_score"),
        )
        .join(User, User.id == ApplicationReview.reviewer_user_id)
        .where(User.organization_id == current_user.organization_id)
        .group_by(ApplicationReview.application_id)
        .subquery()
    )
    stmt = stmt.outerjoin(
        review_summary, review_summary.c.application_id == JobApplication.id
    ).add_columns(
        func.coalesce(review_summary.c.review_count, 0),
        review_summary.c.average_score,
    )
    return [
        JobApplicationListItem(
            **JobApplicationRead.model_validate(application).model_dump(),
            review_count=review_count,
            average_score=average_score,
        )
        for application, review_count, average_score in db.execute(stmt)
    ]


# 15-P-05 — Unico endpoint sin autenticacion de toda la API.
# 5 postulaciones por hora y por IP: holgado para una persona que se
# equivoca y reintenta, inutil para inundar la tabla.
# Ver el alcance real del limitador en app/common/rate_limit.py.
public_application_limit = rate_limit(
    max_requests=5, window_seconds=3600, name="job-application"
)


@router.post(
    "/",
    response_model=JobApplicationRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(public_application_limit)],
)
def create_job_application(
    payload: JobApplicationCreate, db: Session = Depends(get_db)
) -> JobApplicationRead:
    # Sin sesión: el formulario es del sitio y el sitio, de la primera organización, como en leads.
    org_id = db.scalar(select(func.min(Organization.id)))
    if org_id is None:
        raise HTTPException(status_code=503, detail="El sitio aún no tiene organización")
    application = JobApplication(
        **{
            **payload.model_dump(),
            "status": JobApplicationStatus.NEW,
            "organization_id": org_id,
        }
    )
    db.add(application)
    db.commit()
    db.refresh(application)

    # 15-P-07. Mismo criterio que en leads: el aviso va despues del commit y
    # nunca lanza. La postulacion ya esta guardada.
    avisar_postulacion_nueva(
        nombre=application.full_name,
        email=application.email,
        puesto=application.desired_role,
        resumen=application.skills_summary,
    )

    return JobApplicationRead.model_validate(application)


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
    application = _ensure_application_access(db, application_id, current_user)
    return JobApplicationRead.model_validate(application)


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
    application = _ensure_application_access(db, application_id, current_user, lock=True)
    if payload.notify_candidate and current_user.role not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        raise HTTPException(status_code=403, detail="Solo administración puede avisar al postulante")
    try:
        new_status = JobApplicationStatus(payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Estado no válido") from exc

    if new_status in (JobApplicationStatus.OFFER, JobApplicationStatus.HIRED):
        if current_user.role not in (
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
        ):
            raise HTTPException(
                status_code=403,
                detail="No tienes permiso para pasar a oferta o contratado",
            )

    old_status = application.status
    if new_status == old_status:
        result = JobApplicationStatusResult.model_validate(application)
        result.notification_status = "unchanged"
        return result
    if (payload.notify_candidate or payload.expected_status is not None) and payload.expected_status != old_status.value:
        raise HTTPException(status_code=409, detail="El estado cambió. Vuelve a revisar la postulación.")

    if new_status == JobApplicationStatus.HIRED:
        HiringService(db).convert_to_collaborator(
            application, current_user.organization_id
        )

    application.status = new_status
    _record_application_event(
        db,
        application.id,
        "status_change",
        {
            "actor_id": current_user.id,
            "actor_role": current_user.role,
            "from": old_status.value,
            "to": new_status.value,
        },
    )
    db.add(application)
    db.flush()
    result = JobApplicationStatusResult.model_validate(application)
    # AuditService confirma la transición y su historial antes de intentar el correo.
    _record_audit_log(
        db,
        current_user,
        "application_status_changed",
        result.id,
        {"from": old_status.value, "to": new_status.value, "notice_requested": payload.notify_candidate},
    )
    if payload.notify_candidate:
        sent = send_candidate_status(result.email, new_status.value)
        result.notification_status = "sent" if sent else "failed"
        details = {"status": new_status.value, "result": result.notification_status}
        _record_application_event(
            db, result.id, "candidate_notification", {**details, "actor_id": current_user.id}
        )
        action = "application_candidate_notified" if sent else "application_candidate_notice_failed"
        _record_audit_log(db, current_user, action, result.id, details)
    return result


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
    application = _get_application(db, application_id, current_user)
    reviewer = db.scalar(
        select(User).where(
            User.id == payload.reviewer_user_id,
            User.organization_id == current_user.organization_id,
        )
    )
    lim = limite(db)
    ajeno = lim is not None and reviewer is not None and reviewer.id not in set(db.scalars(lim.personas()))
    if not reviewer or ajeno or reviewer.role_code == RoleCode.CLIENT:
        raise HTTPException(status_code=404, detail="Revisor no encontrado")

    existing = db.scalar(
        select(ApplicationAssignment).where(
            ApplicationAssignment.application_id == application.id,
            ApplicationAssignment.reviewer_user_id == payload.reviewer_user_id,
        )
    )
    if existing:
        return ApplicationAssignmentRead.model_validate(existing)

    assignment = ApplicationAssignment(
        application_id=application.id,
        reviewer_user_id=payload.reviewer_user_id,
        assigned_by_user_id=current_user.id,
        role=payload.role or "reviewer",
        assigned_at=utcnow(),
    )
    _record_application_event(
        db,
        application.id,
        "assignment",
        {
            "actor_id": current_user.id,
            "reviewer_user_id": payload.reviewer_user_id,
            "role": assignment.role,
        },
    )
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    _record_audit_log(
        db,
        current_user,
        "application_assignment_created",
        application.id,
        {"reviewer_user_id": payload.reviewer_user_id, "role": assignment.role},
    )
    return ApplicationAssignmentRead.model_validate(assignment)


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
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationAssignment)
        .where(ApplicationAssignment.application_id == application_id)
        .order_by(ApplicationAssignment.assigned_at.desc())
    )
    return [
        ApplicationAssignmentRead.model_validate(item)
        for item in db.scalars(stmt).all()
    ]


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
    application = _ensure_application_access(db, application_id, current_user)
    try:
        recommendation = ApplicationRecommendation(payload.recommendation)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Recomendación no válida") from exc

    review = ApplicationReview(
        application_id=application.id,
        reviewer_user_id=current_user.id,
        score=payload.score,
        recommendation=recommendation,
        notes=payload.notes,
    )
    _record_application_event(
        db,
        application.id,
        "review",
        {
            "actor_id": current_user.id,
            "score": payload.score,
            "recommendation": recommendation.value,
        },
    )
    db.add(review)
    db.commit()
    db.refresh(review)
    _record_audit_log(
        db,
        current_user,
        "application_review_created",
        application.id,
        {"score": payload.score, "recommendation": recommendation.value},
    )
    return ApplicationReviewRead.model_validate(review)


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
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationReview)
        .where(ApplicationReview.application_id == application_id)
        .order_by(ApplicationReview.created_at.desc())
    )
    return [
        ApplicationReviewRead.model_validate(item) for item in db.scalars(stmt).all()
    ]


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
    application = _ensure_application_access(db, application_id, current_user)
    note = ApplicationNote(
        application_id=application.id,
        author_user_id=current_user.id,
        note=payload.note,
        visibility=payload.visibility,
    )
    _record_application_event(
        db,
        application.id,
        "note",
        {"actor_id": current_user.id, "visibility": payload.visibility},
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    _record_audit_log(
        db,
        current_user,
        "application_note_created",
        application.id,
        {"visibility": payload.visibility},
    )
    return ApplicationNoteRead.model_validate(note)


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
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationNote)
        .where(ApplicationNote.application_id == application_id)
        .order_by(ApplicationNote.created_at.desc())
    )
    return [ApplicationNoteRead.model_validate(item) for item in db.scalars(stmt).all()]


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
    application = _ensure_application_access(db, application_id, current_user)
    attachment = ApplicationAttachment(
        application_id=application.id,
        file_url=payload.file_url,
        file_type=payload.file_type,
        uploaded_by_user_id=current_user.id,
    )
    _record_application_event(
        db,
        application.id,
        "attachment",
        {"actor_id": current_user.id, "file_type": payload.file_type},
    )
    db.add(attachment)
    db.commit()
    db.refresh(attachment)
    _record_audit_log(
        db,
        current_user,
        "application_attachment_created",
        application.id,
        {"file_type": payload.file_type},
    )
    return ApplicationAttachmentRead.model_validate(attachment)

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
    application = _ensure_application_access(db, application_id, current_user)
    saved = await storage.save(file, f"applications/{application.id}", DOCUMENT_TYPES)
    attachment = ApplicationAttachment(
        application_id=application.id,
        file_url="pending",
        file_key=saved.key,
        file_name=saved.original_name,
        file_type=saved.content_type,
        file_size=saved.size,
        uploaded_by_user_id=current_user.id,
    )
    db.add(attachment)
    db.flush()
    attachment.file_url = f"/api/v1/job-applications/{application.id}/attachments/{attachment.id}/download"
    if saved.content_type == "application/pdf":
        application.cv_url = attachment.file_url
    _record_application_event(db, application.id, "attachment", {"actor_id": current_user.id})
    db.commit()
    db.refresh(attachment)
    _record_audit_log(db, current_user, "application_attachment_uploaded", application.id, {})
    return ApplicationAttachmentRead.model_validate(attachment)

@router.get("/{application_id}/attachments/{attachment_id}/download")
def download_application_attachment(
    application_id: int,
    attachment_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> FileResponse:
    _ensure_application_access(db, application_id, current_user)
    attachment = db.scalar(
        select(ApplicationAttachment).where(
            ApplicationAttachment.id == attachment_id,
            ApplicationAttachment.application_id == application_id,
        )
    )
    if not attachment or not attachment.file_key:
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    path = storage.resolve(attachment.file_key)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    return FileResponse(path, media_type=attachment.file_type, filename=attachment.file_name)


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
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationAttachment)
        .where(ApplicationAttachment.application_id == application_id)
        .order_by(ApplicationAttachment.created_at.desc())
    )
    return [
        ApplicationAttachmentRead.model_validate(item)
        for item in db.scalars(stmt).all()
    ]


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
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationEvent)
        .where(ApplicationEvent.application_id == application_id)
        .order_by(ApplicationEvent.created_at)
    )
    return [
        ApplicationEventRead.model_validate(item) for item in db.scalars(stmt).all()
    ]
