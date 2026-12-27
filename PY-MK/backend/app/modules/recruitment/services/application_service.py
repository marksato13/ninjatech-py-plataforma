"""Reglas de las postulaciones: acceso del revisor, estados, avisos, valoraciones y archivos."""

from __future__ import annotations

import json
from collections.abc import Iterable
from datetime import date, datetime, time
from urllib.parse import urlsplit

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.common.email import avisar_postulacion_nueva, send_candidate_status
from app.common.filtro_lineas import limite
from app.common.storage import DOCUMENT_TYPES, storage
from app.core.time_utils import utcnow
from app.db.models.application_assignment import ApplicationAssignment
from app.db.models.application_attachment import ApplicationAttachment
from app.db.models.application_event import ApplicationEvent
from app.db.models.application_note import ApplicationNote
from app.db.models.application_review import ApplicationReview
from app.db.models.enums import (
    ApplicationRecommendation,
    JobApplicationStatus,
    RoleCode,
    UserStatus,
)
from app.db.models.job_application import JobApplication
from app.db.models.organization import Organization
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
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
from app.modules.recruitment.services.hiring_service import HiringService


# Los decide administración, y solo ella los deshace.
_RESERVADOS = (JobApplicationStatus.OFFER, JobApplicationStatus.HIRED)


def _enlace(valor: str | None) -> str | None:
    """Un enlace que el navegador puede abrir; vacío cuenta como sin enlace."""
    if not valor:
        return None
    try:
        partes = urlsplit(valor)
        valido = partes.scheme in ("http", "https") and bool(partes.hostname) and not any(c.isspace() for c in valor)
    except ValueError:
        valido = False
    if not valido:
        raise HTTPException(status_code=422, detail="El enlace debe empezar por https:// o http:// y no llevar espacios")
    return valor


def _nombres(db: Session, current_user: CurrentUser, ids: Iterable[object]) -> dict[int, str]:
    """Quien ve la postulación ve quién intervino, aunque no pueda abrir la lista de usuarios."""
    buscados = {i for i in ids if isinstance(i, int)}
    if not buscados:
        return {}
    return dict(db.execute(select(User.id, User.full_name).where(
        User.id.in_(buscados), User.organization_id == current_user.organization_id)).all())


def _get_application(    db: Session, application_id: int, current_user: CurrentUser, *, lock: bool = False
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


def list_job_applications(
    db: Session,
    current_user: CurrentUser,
    status_filter: JobApplicationStatus | None,
    desired_role: str | None,
    reviewer_id: int | None,
    date_from: date | None,
    date_to: date | None,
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
        stmt = stmt.where(JobApplication.desired_role.icontains(desired_role.strip(), autoescape=True))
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


def create_job_application(db: Session, payload: JobApplicationCreate) -> JobApplicationRead:
    # Sin sesión: el formulario es del sitio y el sitio, de la primera organización, como en leads.
    org_id = db.scalar(select(func.min(Organization.id)))
    if org_id is None:
        raise HTTPException(status_code=503, detail="El sitio aún no tiene organización")
    application = JobApplication(
        **{
            **payload.model_dump(),
            "cv_url": _enlace(payload.cv_url),
            "portfolio_url": _enlace(payload.portfolio_url),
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


def get_job_application(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
) -> JobApplicationRead:
    application = _ensure_application_access(db, application_id, current_user)
    return JobApplicationRead.model_validate(application)


def update_job_application_status(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    payload: JobApplicationUpdate,
) -> JobApplicationStatusResult:
    application = _ensure_application_access(db, application_id, current_user, lock=True)
    if payload.notify_candidate and current_user.role not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        raise HTTPException(status_code=403, detail="Solo administración puede avisar al postulante")
    try:
        new_status = JobApplicationStatus(payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Estado no válido") from exc

    if new_status in _RESERVADOS or application.status in _RESERVADOS:
        if current_user.role not in (
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
        ):
            raise HTTPException(
                status_code=403,
                detail="Solo administración cambia una oferta o una contratación",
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


def assign_application_reviewer(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    payload: ApplicationAssignmentCreate,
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
    if not reviewer.is_active or reviewer.status != UserStatus.ACTIVE:
        raise HTTPException(status_code=422, detail="La cuenta de esa persona está inactiva")

    existing = db.scalar(
        select(ApplicationAssignment).where(
            ApplicationAssignment.application_id == application.id,
            ApplicationAssignment.reviewer_user_id == payload.reviewer_user_id,
        )
    )
    if existing:
        rol = payload.role or existing.role
        if rol != existing.role:
            anterior, existing.role = existing.role, rol
            _record_application_event(db, application.id, "assignment", {
                "actor_id": current_user.id, "reviewer_user_id": existing.reviewer_user_id, "role": rol,
            })
            db.commit()
            _record_audit_log(db, current_user, "application_assignment_updated", application.id, {
                "reviewer_user_id": payload.reviewer_user_id, "from": anterior, "to": rol,
            })
            db.refresh(existing)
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


def remove_application_reviewer(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    reviewer_user_id: int,
) -> list[ApplicationAssignmentRead]:
    """D-26: quitar no es borrar. Se retira el acceso; sus notas, evaluaciones y el historial se conservan.

    Mismas reglas que asignar: solo gestión y solo en una postulación que ve (organización y línea).
    """
    application = _get_application(db, application_id, current_user, lock=True)
    assignment = db.scalar(
        select(ApplicationAssignment).where(
            ApplicationAssignment.application_id == application.id,
            ApplicationAssignment.reviewer_user_id == reviewer_user_id,
        )
    )
    if assignment is None:
        raise HTTPException(status_code=404, detail="Esa persona no es revisora de esta postulación")
    rol = assignment.role
    _record_application_event(db, application.id, "unassignment", {
        "actor_id": current_user.id, "reviewer_user_id": reviewer_user_id, "role": rol,
    })
    db.delete(assignment)
    db.flush()
    _record_audit_log(db, current_user, "application_assignment_removed", application.id, {
        "reviewer_user_id": reviewer_user_id, "role": rol,
    })
    return list_application_assignments(db, current_user, application.id)


def list_application_assignments(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
) -> list[ApplicationAssignmentRead]:
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationAssignment)
        .where(ApplicationAssignment.application_id == application_id)
        .order_by(ApplicationAssignment.assigned_at.desc())
    )
    filas = db.scalars(stmt).all()
    nombres = _nombres(db, current_user, (x.reviewer_user_id for x in filas))
    return [
        ApplicationAssignmentRead.model_validate(x).model_copy(update={"reviewer_name": nombres.get(x.reviewer_user_id)})
        for x in filas
    ]


def create_application_review(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    payload: ApplicationReviewCreate,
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


def list_application_reviews(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
) -> list[ApplicationReviewRead]:
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationReview)
        .where(ApplicationReview.application_id == application_id)
        .order_by(ApplicationReview.created_at.desc())
    )
    filas = db.scalars(stmt).all()
    nombres = _nombres(db, current_user, (x.reviewer_user_id for x in filas))
    return [
        ApplicationReviewRead.model_validate(x).model_copy(update={"reviewer_name": nombres.get(x.reviewer_user_id)})
        for x in filas
    ]


def create_application_note(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    payload: ApplicationNoteCreate,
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


def list_application_notes(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
) -> list[ApplicationNoteRead]:
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationNote)
        .where(ApplicationNote.application_id == application_id)
        .order_by(ApplicationNote.created_at.desc())
    )
    filas = db.scalars(stmt).all()
    nombres = _nombres(db, current_user, (x.author_user_id for x in filas))
    return [
        ApplicationNoteRead.model_validate(x).model_copy(update={"author_name": nombres.get(x.author_user_id)})
        for x in filas
    ]


def create_application_attachment(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    payload: ApplicationAttachmentCreate,
) -> ApplicationAttachmentRead:
    application = _ensure_application_access(db, application_id, current_user)
    attachment = ApplicationAttachment(
        application_id=application.id,
        file_url=_enlace(payload.file_url),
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


async def upload_application_attachment(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    file: UploadFile,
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


def download_application_attachment(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
    attachment_id: int,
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


def list_application_attachments(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
) -> list[ApplicationAttachmentRead]:
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationAttachment)
        .where(ApplicationAttachment.application_id == application_id)
        .order_by(ApplicationAttachment.created_at.desc())
    )
    filas = db.scalars(stmt).all()
    nombres = _nombres(db, current_user, (x.uploaded_by_user_id for x in filas))
    return [
        ApplicationAttachmentRead.model_validate(x).model_copy(
            update={"uploaded_by_name": nombres.get(x.uploaded_by_user_id)})
        for x in filas
    ]


def list_application_timeline(
    db: Session,
    current_user: CurrentUser,
    application_id: int,
) -> list[ApplicationEventRead]:
    _ensure_application_access(db, application_id, current_user)
    stmt = (
        select(ApplicationEvent)
        .where(ApplicationEvent.application_id == application_id)
        .order_by(ApplicationEvent.created_at)
    )
    filas = [(x, json.loads(x.payload_json or "{}")) for x in db.scalars(stmt).all()]
    nombres = _nombres(db, current_user, (d.get(k) for _, d in filas for k in ("actor_id", "reviewer_user_id")))
    return [
        ApplicationEventRead.model_validate(x).model_copy(update={
            "actor_name": nombres.get(datos.get("actor_id")),
            "reviewer_name": nombres.get(datos.get("reviewer_user_id")),
        })
        for x, datos in filas
    ]
