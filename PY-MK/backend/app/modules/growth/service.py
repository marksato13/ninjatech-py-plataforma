"""Reglas de Crecimiento: progreso, validación de tareas y cambios de nivel."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.filtro_lineas import solo_personas
from app.core import niveles as N
from app.core.time_utils import utcnow
from app.db.models.enums import CertificationStatus, ProjectTaskStatus, RoleCode, SkillStatus
from app.db.models.growth import LevelChange, TaskReview
from app.db.models.project import Project
from app.db.models.project_task import ProjectTask
from app.db.models.study_plan import StudyEnrollment, StudyProgress
from app.db.models.user import User
from app.db.models.user_certification import UserCertification
from app.db.models.user_skill import UserSkill
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.growth.schemas import (
    CambioOut,
    CorregirIn,
    LogroOut,
    MiProgresoOut,
    NivelOut,
    ProgresoOut,
    RequisitoOut,
    SubirIn,
    TareaPendienteOut,
    ValidacionOut,
    ValidarIn,
)


def _colaboradores(db: Session, org: int) -> list[User]:
    return list(db.scalars(solo_personas(db, select(User).where(
        User.organization_id == org, User.role_code == RoleCode.COLLABORATOR
    ).order_by(User.full_name, User.id), User.id)))


def _colaborador(db: Session, user: CurrentUser, user_id: int, *, bloquear: bool = False) -> User:
    q = select(User).where(User.id == user_id, User.organization_id == user.organization_id,
                           User.role_code == RoleCode.COLLABORATOR)
    q = solo_personas(db, q, User.id)
    u = db.scalar(q.with_for_update() if bloquear else q)
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Colaborador no encontrado")
    return u


def _contar(db: Session, columna, *donde) -> dict[int, int]:
    return dict(db.execute(select(columna, func.count()).where(*donde).group_by(columna)).all())


def _progresos(db: Session, org: int, usuarios: list[User]) -> list[ProgresoOut]:
    ids = [u.id for u in usuarios]
    nivel: dict[int, int] = dict(db.execute(select(LevelChange.user_id, LevelChange.level).where(
        LevelChange.user_id.in_(ids), LevelChange.organization_id == org).order_by(LevelChange.id)).all())
    tareas: dict[int, int] = {}
    puntos: dict[int, int] = {}
    for uid, d, c in db.execute(select(TaskReview.user_id, TaskReview.difficulty, TaskReview.quality).where(
            TaskReview.user_id.in_(ids), TaskReview.organization_id == org)):
        tareas[uid] = tareas.get(uid, 0) + 1
        puntos[uid] = puntos.get(uid, 0) + N.puntos_tarea(d, c)
    modulos = dict(db.execute(
        select(StudyEnrollment.user_id, func.count()).join(StudyProgress, StudyProgress.enrollment_id == StudyEnrollment.id)
        .where(StudyEnrollment.user_id.in_(ids), StudyEnrollment.organization_id == org,
               StudyProgress.status == "validated").group_by(StudyEnrollment.user_id)).all())
    # Distintas: declarar dos veces la misma habilidad no suma dos.
    skills = dict(db.execute(
        select(UserSkill.user_id, func.count(func.distinct(UserSkill.skill_id))).where(
            UserSkill.user_id.in_(ids), UserSkill.status == SkillStatus.APPROVED).group_by(UserSkill.user_id)).all())
    certs = _contar(db, UserCertification.user_id, UserCertification.user_id.in_(ids),
                    UserCertification.status == CertificationStatus.APPROVED,
                    or_(UserCertification.expires_at.is_(None), UserCertification.expires_at >= utcnow()))
    salida = []
    for u in usuarios:
        t, m, s, c = (x.get(u.id, 0) for x in (tareas, modulos, skills, certs))
        total = puntos.get(u.id, 0) + m * N.PUNTOS_MODULO + s * N.PUNTOS_SKILL + c * N.PUNTOS_CERTIFICACION
        actual = N.POR_NUMERO[nivel.get(u.id, 1)]
        sig = N.POR_NUMERO.get(actual.numero + 1)
        req = [] if sig is None else [
            RequisitoOut(code=k, actual=v, meta=meta)
            for k, v, meta in (("puntos", total, sig.puntos), ("tareas", t, sig.tareas),
                               ("skills", s, sig.skills), ("certificaciones", c, sig.certificaciones)) if meta]
        salida.append(ProgresoOut(
            user_id=u.id, full_name=u.full_name, is_active=u.is_active, level=NivelOut.model_validate(actual),
            next_level=NivelOut.model_validate(sig) if sig else None, points=total, tasks=t, modules=m, skills=s,
            certifications=c, requirements=req,
            can_promote=sig is not None and all(r.actual >= r.meta for r in req)))
    return salida


def _validacion(r: TaskReview) -> ValidacionOut:
    return ValidacionOut(id=r.id, title=r.title, difficulty=r.difficulty, quality=r.quality, feedback=r.feedback,
                         points=N.puntos_tarea(r.difficulty, r.quality), created_at=r.created_at)


def _cambiar(db: Session, user: CurrentUser, u: User, antes: int, nivel: int, nota: str | None, accion: str) -> None:
    db.add(LevelChange(organization_id=user.organization_id, user_id=u.id, level=nivel, granted_by=user.id, note=nota))
    AuditService(db).record(user.organization_id, accion, "users", str(u.id), user.id,
                            metadata_json=json.dumps({"before": antes, "after": nivel}))


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def niveles() -> list[NivelOut]:
    return [NivelOut.model_validate(n) for n in N.NIVELES]


def mi_progreso(db: Session, user: CurrentUser) -> MiProgresoOut:
    p = _progresos(db, user.organization_id, [_colaborador(db, user, user.id)])[0]
    revs = list(db.scalars(select(TaskReview).where(
        TaskReview.user_id == user.id, TaskReview.organization_id == user.organization_id
    ).order_by(TaskReview.id.desc())))
    cambios = list(db.scalars(select(LevelChange).where(
        LevelChange.user_id == user.id, LevelChange.organization_id == user.organization_id
    ).order_by(LevelChange.id.desc())))
    excelentes = sum(r.quality == 3 for r in revs)
    logros = [
        ("primera-tarea", "Primera tarea validada", p.tasks >= 1),
        ("diez-tareas", "Diez tareas validadas", p.tasks >= 10),
        ("excelencia", "Cinco tareas excelentes", excelentes >= 5),
        ("reto", "Primera tarea difícil", any(r.difficulty == 3 for r in revs)),
        ("primera-skill", "Primera habilidad verificada", p.skills >= 1),
        ("primer-modulo", "Primer módulo de estudio validado", p.modules >= 1),
        ("certificado", "Primera certificación vigente", p.certifications >= 1),
    ]
    return MiProgresoOut(
        **p.model_dump(), reviews=[_validacion(r) for r in revs[:20]],
        history=[CambioOut.model_validate(c) for c in cambios],
        achievements=[LogroOut(code=a, nombre=b, conseguido=c) for a, b, c in logros])


def equipo(db: Session, user: CurrentUser) -> list[ProgresoOut]:
    return _progresos(db, user.organization_id, _colaboradores(db, user.organization_id))


def pendientes(db: Session, user: CurrentUser) -> list[TareaPendienteOut]:
    filas = db.execute(
        select(ProjectTask, Project.name, User.full_name)
        .join(Project, Project.id == ProjectTask.project_id)
        .join(User, User.id == ProjectTask.assigned_user_id)
        .outerjoin(TaskReview, TaskReview.task_id == ProjectTask.id)
        .where(ProjectTask.organization_id == user.organization_id, ProjectTask.status == ProjectTaskStatus.DONE,
               User.organization_id == user.organization_id, User.role_code == RoleCode.COLLABORATOR,
               TaskReview.id.is_(None))
        .order_by(ProjectTask.updated_at, ProjectTask.id))
    return [TareaPendienteOut(task_id=t.id, title=t.title, project_name=p, user_id=t.assigned_user_id, full_name=n)
            for t, p, n in filas]


def validar(db: Session, user: CurrentUser, task_id: int, payload: ValidarIn) -> ValidacionOut:
    # Bloquea la tarea: que no la reabran ni la reasignen mientras se valida.
    tarea = db.scalar(select(ProjectTask).where(
        ProjectTask.id == task_id, ProjectTask.organization_id == user.organization_id).with_for_update())
    if tarea is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Tarea no encontrada")
    if tarea.status != ProjectTaskStatus.DONE:
        raise HTTPException(status.HTTP_409_CONFLICT, "La tarea todavía no está hecha")
    _colaborador(db, user, tarea.assigned_user_id)
    r = TaskReview(organization_id=user.organization_id, task_id=tarea.id, user_id=tarea.assigned_user_id,
                   reviewer_id=user.id, title=tarea.title, **payload.model_dump())
    db.add(r)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "La tarea ya está validada") from None
    AuditService(db).record(
        user.organization_id, "task.reviewed", "task_reviews", str(r.id), user.id,
        metadata_json=json.dumps({"task_id": task_id, "user_id": r.user_id, "difficulty": r.difficulty, "quality": r.quality}))
    return _validacion(r)


def deshacer(db: Session, user: CurrentUser, review_id: int) -> None:
    r = db.scalar(select(TaskReview).where(
        TaskReview.id == review_id, TaskReview.organization_id == user.organization_id))
    if r is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Validación no encontrada")
    datos = {"task_id": r.task_id, "user_id": r.user_id, "difficulty": r.difficulty, "quality": r.quality}
    db.delete(r)
    AuditService(db).record(user.organization_id, "task.review_deleted", "task_reviews", str(review_id), user.id,
                            metadata_json=json.dumps(datos))


def subir(db: Session, user: CurrentUser, user_id: int, payload: SubirIn) -> ProgresoOut:
    # Bloquea a la persona: dos admins a la vez no la suben dos niveles.
    u = _colaborador(db, user, user_id, bloquear=True)
    p = _progresos(db, user.organization_id, [u])[0]
    if not p.can_promote:
        raise HTTPException(status.HTTP_409_CONFLICT, "Todavía no cumple los requisitos del siguiente nivel")
    _cambiar(db, user, u, p.level.numero, p.level.numero + 1, payload.note, "user.level_promoted")
    return _progresos(db, user.organization_id, [u])[0]


def corregir(db: Session, user: CurrentUser, user_id: int, payload: CorregirIn) -> ProgresoOut:
    u = _colaborador(db, user, user_id, bloquear=True)
    p = _progresos(db, user.organization_id, [u])[0]
    if p.level.numero != payload.level:
        _cambiar(db, user, u, p.level.numero, payload.level, payload.note, "user.level_corrected")
    return _progresos(db, user.organization_id, [u])[0]
