"""Reglas de Formación: rutas, inscripciones, avance, validación y acceso a repositorios."""

from __future__ import annotations

import json
from datetime import date

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common import accesos
from app.common.filtro_lineas import solo_personas
from app.core.time_utils import utcnow
from app.db.models.enums import RoleCode
from app.db.models.study_plan import (
    StudyEnrollment,
    StudyModule,
    StudyPlan,
    StudyProgress,
    StudyRepoAccessRequest,
)
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.study.schemas import (
    AsignarIn,
    AvanceIn,
    AvanceModulo,
    EnrollIn,
    EquipoFila,
    InscripcionDetalle,
    InscripcionOut,
    Linea,
    ModuloEditar,
    ModuloOut,
    PedidoIn,
    PedidoOut,
    PedidoRespuesta,
    PlanDetalle,
    PlanEditar,
    PlanOut,
)

HECHOS = {"completed", "validated"}


def _instructor(db: Session, user: CurrentUser) -> bool:
    return accesos.de_persona(db, user).puede("training.instructor")


def _guardar_o_409(db: Session, mensaje: str) -> None:
    """`flush` que convierte un choque con una restricción única en 409, no en 500.

    Dos peticiones simultáneas pueden pasar la comprobación previa; la base se queda con una.
    """
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, mensaje) from None


def _modulos(db: Session, plan_id: int) -> list[StudyModule]:
    return list(db.scalars(
        select(StudyModule).where(StudyModule.plan_id == plan_id).order_by(StudyModule.position)
    ).all())


def _peso(m: StudyModule) -> int:
    return m.estimated_hours or 1


def _resumen(db: Session, insc: StudyEnrollment, plan: StudyPlan):
    """(percent, hechos, total, horas_hechas, horas_total, modulos, avance_por_modulo)."""
    modulos = _modulos(db, plan.id)
    avance = {
        p.module_id: p
        for p in db.scalars(
            select(StudyProgress).where(StudyProgress.enrollment_id == insc.id)
        ).all()
    }
    total_peso = sum(_peso(m) for m in modulos) or 1
    hecho_peso = sum(_peso(m) for m in modulos if avance.get(m.id) and avance[m.id].status in HECHOS)
    hechos = sum(1 for m in modulos if avance.get(m.id) and avance[m.id].status in HECHOS)
    horas_total = sum(m.estimated_hours or 0 for m in modulos)
    horas_hechas = sum(m.estimated_hours or 0 for m in modulos
                       if avance.get(m.id) and avance[m.id].status in HECHOS)
    return round(100 * hecho_peso / total_peso), hechos, len(modulos), horas_hechas, horas_total, modulos, avance


def _inscripcion_propia(db: Session, user: CurrentUser, enrollment_id: int) -> StudyEnrollment:
    insc = db.scalar(select(StudyEnrollment).where(
        StudyEnrollment.id == enrollment_id,
        StudyEnrollment.user_id == user.id,
        StudyEnrollment.organization_id == user.organization_id,
    ))
    if insc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Inscripción no encontrada")
    return insc


def _out(db, insc, plan) -> InscripcionOut:
    p, h, t, hh, ht, _, _ = _resumen(db, insc, plan)
    return InscripcionOut(
        id=insc.id, plan_id=plan.id, plan_name=plan.name, exam_code=plan.exam_code,
        target_date=insc.target_date, weekly_hours=insc.weekly_hours,
        percent=p, modules_done=h, modules_total=t, hours_done=hh, hours_total=ht,
    )


def _inscrito(db: Session, user_id: int, plan_id: int, organization_id: int) -> bool:
    return db.scalar(select(StudyEnrollment.id).where(
        StudyEnrollment.user_id == user_id, StudyEnrollment.plan_id == plan_id,
        StudyEnrollment.organization_id == organization_id)) is not None


def _plan_out(db: Session, p: StudyPlan) -> PlanOut:
    return PlanOut(
        id=p.id, name=p.name, slug=p.slug, area=p.area, description=p.description,
        target_certification=p.target_certification, vendor=p.vendor, exam_code=p.exam_code,
        estimated_hours=p.estimated_hours, modules_count=len(_modulos(db, p.id)),
        line=p.line, provider=p.provider, audience=p.audience, has_repository=bool(p.repository_url),
    )


def _modulo_out(m: StudyModule, ve_material: bool) -> ModuloOut:
    return ModuloOut(
        id=m.id, position=m.position, title=m.title, objective=m.objective, topics=m.topics,
        lab=m.lab, estimated_hours=m.estimated_hours, weight_percent=m.weight_percent,
        resource_url=m.resource_url if ve_material else None,
    )


def _plan_de_org(db: Session, user: CurrentUser, plan_id: int) -> StudyPlan:
    plan = db.scalar(select(StudyPlan).where(
        StudyPlan.id == plan_id,
        StudyPlan.organization_id == user.organization_id,
        StudyPlan.is_active == True,  # noqa: E712
    ))
    if plan is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Plan no encontrado")
    # Un cliente solo sabe de las rutas que le asignaron.
    if user.role == RoleCode.CLIENT.value and not _inscrito(db, user.id, plan.id, user.organization_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Plan no encontrado")
    return plan


def _pedido_out(db: Session, x: StudyRepoAccessRequest) -> PedidoOut:
    plan = db.scalar(select(StudyPlan).where(StudyPlan.id == x.plan_id,
                                             StudyPlan.organization_id == x.organization_id))
    persona = db.scalar(select(User).where(User.id == x.user_id, User.organization_id == x.organization_id))
    return PedidoOut(id=x.id, plan_id=x.plan_id, plan_name=plan.name if plan else "—", user_id=x.user_id,
                     user_name=persona.full_name if persona else "—", github_user=x.github_user, note=x.note,
                     status=x.status, created_at=x.created_at, resolved_at=x.resolved_at)


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def listar_planes(db: Session, user: CurrentUser, line: Linea | None) -> list[PlanOut]:
    q = select(StudyPlan).where(
        StudyPlan.organization_id == user.organization_id,
        StudyPlan.is_active == True,  # noqa: E712
    )
    if line is not None:
        q = q.where(StudyPlan.line == line)
    if user.role == RoleCode.CLIENT.value:
        q = q.where(StudyPlan.id.in_(select(StudyEnrollment.plan_id).where(
            StudyEnrollment.user_id == user.id, StudyEnrollment.organization_id == user.organization_id)))
    return [_plan_out(db, p) for p in db.scalars(q.order_by(StudyPlan.name)).all()]


def ver_plan(db: Session, user: CurrentUser, plan_id: int) -> PlanDetalle:
    p = _plan_de_org(db, user, plan_id)
    ve = _instructor(db, user) or _inscrito(db, user.id, p.id, user.organization_id)
    return PlanDetalle(
        **_plan_out(db, p).model_dump(),
        modules=[_modulo_out(m, ve) for m in _modulos(db, p.id)],
        repository_url=p.repository_url if ve else None,
        repository_locked=bool(p.repository_url) and not ve,
    )


def inscribirse(db: Session, user: CurrentUser, plan_id: int, payload: EnrollIn) -> InscripcionOut:
    plan = _plan_de_org(db, user, plan_id)
    if plan.audience == "cliente":
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta ruta es para clientes: la asigna un admin")
    ya = db.scalar(select(StudyEnrollment).where(
        StudyEnrollment.user_id == user.id, StudyEnrollment.plan_id == plan.id))
    if ya is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya estás inscrito en este plan")
    insc = StudyEnrollment(
        organization_id=user.organization_id, user_id=user.id, plan_id=plan.id,
        started_at=date.today(), target_date=payload.target_date, weekly_hours=payload.weekly_hours,
    )
    db.add(insc)
    _guardar_o_409(db, "Ya estás inscrito en este plan")
    AuditService(db).record(
        organization_id=user.organization_id, action="create", entity_type="study_enrollment",
        entity_id=str(insc.id), user_id=user.id,
    )
    db.commit()
    return _out(db, insc, plan)


def mis_inscripciones(db: Session, user: CurrentUser) -> list[InscripcionOut]:
    filas = db.scalars(select(StudyEnrollment).where(
        StudyEnrollment.user_id == user.id,
        StudyEnrollment.organization_id == user.organization_id,
    ).order_by(StudyEnrollment.id)).all()
    salida = []
    for i in filas:
        plan = db.get(StudyPlan, i.plan_id)
        if plan is not None:
            salida.append(_out(db, i, plan))
    return salida


def mi_detalle(db: Session, user: CurrentUser, enrollment_id: int) -> InscripcionDetalle:
    insc = _inscripcion_propia(db, user, enrollment_id)
    plan = db.get(StudyPlan, insc.plan_id)
    p, h, t, hh, ht, mods, avance = _resumen(db, insc, plan)
    return InscripcionDetalle(
        **_out(db, insc, plan).model_dump(),
        modules=[AvanceModulo(
            id=m.id, position=m.position, title=m.title, objective=m.objective, topics=m.topics,
            lab=m.lab, estimated_hours=m.estimated_hours, weight_percent=m.weight_percent,
            status=(avance[m.id].status if m.id in avance else "pending"),
            hours_spent=(avance[m.id].hours_spent if m.id in avance else None),
            evidence_url=(avance[m.id].evidence_url if m.id in avance else None),
            notes=(avance[m.id].notes if m.id in avance else None),
            progress_id=(avance[m.id].id if m.id in avance else None),
            validated=bool(m.id in avance and avance[m.id].status == "validated"),
            resource_url=m.resource_url,
        ) for m in mods],
    )


def marcar_avance(db: Session, user: CurrentUser,
                  enrollment_id: int, module_id: int, payload: AvanceIn) -> InscripcionOut:
    insc = _inscripcion_propia(db, user, enrollment_id)
    modulo = db.scalar(select(StudyModule).where(
        StudyModule.id == module_id, StudyModule.plan_id == insc.plan_id))
    if modulo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Módulo no encontrado")
    fila = db.scalar(select(StudyProgress).where(
        StudyProgress.enrollment_id == insc.id, StudyProgress.module_id == module_id))
    if fila is None:
        fila = StudyProgress(enrollment_id=insc.id, module_id=module_id, status="pending")
        db.add(fila)
    # Una vez validado por un tutor, quien estudia no lo puede desmarcar: la validacion
    # es un juicio de otra persona sobre un contenido concreto. Si cambia, hay que volver
    # a validarlo, no borrarlo en silencio.
    nuevo = payload.status
    if fila.status == "validated" and nuevo not in (None, "completed"):
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "Este módulo ya fue validado por un tutor; no se puede retroceder.")
    ahora = utcnow()
    # La validacion se dio sobre una evidencia y unas horas concretas. Si quien estudia
    # cambia cualquiera de las dos, lo validado ya no es lo que hay: vuelve a
    # «completado» y pide otra validacion. Las notas son suyas y no invalidan nada.
    revalidar = fila.status == "validated" and any(
        getattr(payload, campo) is not None and getattr(payload, campo) != getattr(fila, campo)
        for campo in ("hours_spent", "evidence_url"))
    if revalidar:
        nuevo = "completed"
    if nuevo is not None and nuevo != "pending" and fila.started_at is None:
        fila.started_at = ahora
    if nuevo is not None and (fila.status != "validated" or revalidar) and nuevo != fila.status:
        # Solo cambia la fecha de completado si cambia el estado: guardar dos veces
        # «completado» no la mueve, y un modulo validado que no cambia la conserva.
        fila.completed_at = ahora if nuevo == "completed" else None
        fila.status = nuevo
    elif revalidar:
        fila.status = "completed"
    if revalidar:
        fila.validated_by = None
        fila.validated_at = None
        AuditService(db).record(
            organization_id=user.organization_id, action="revalidation_required",
            entity_type="study_progress", entity_id=str(fila.id), user_id=user.id,
        )
    for campo in ("hours_spent", "evidence_url", "notes"):
        valor = getattr(payload, campo)
        if valor is not None:
            setattr(fila, campo, valor)
    db.commit()
    return _out(db, insc, db.get(StudyPlan, insc.plan_id))


def avance_del_equipo(db: Session, user: CurrentUser) -> list[EquipoFila]:
    filas = db.scalars(select(StudyEnrollment).where(
        StudyEnrollment.organization_id == user.organization_id).order_by(StudyEnrollment.id)).all()
    salida = []
    for i in filas:
        plan, persona = db.get(StudyPlan, i.plan_id), db.get(User, i.user_id)
        if plan is None or persona is None:
            continue
        p, h, t, _, _, mods, avance = _resumen(db, i, plan)
        salida.append(EquipoFila(
            enrollment_id=i.id, user_id=persona.id, user_name=persona.full_name,
            plan_name=plan.name, percent=p, modules_done=h, modules_total=t,
            pending_validation=sum(1 for m in mods if m.id in avance and avance[m.id].status == "completed"),
        ))
    return salida


def detalle_del_equipo(db: Session, user: CurrentUser, enrollment_id: int) -> InscripcionDetalle:
    insc = db.scalar(select(StudyEnrollment).where(
        StudyEnrollment.id == enrollment_id,
        StudyEnrollment.organization_id == user.organization_id))
    if insc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Inscripción no encontrada")
    plan = db.get(StudyPlan, insc.plan_id)
    _, _, _, _, _, mods, avance = _resumen(db, insc, plan)
    return InscripcionDetalle(
        **_out(db, insc, plan).model_dump(),
        modules=[AvanceModulo(
            id=m.id, position=m.position, title=m.title, objective=m.objective, topics=m.topics,
            lab=m.lab, estimated_hours=m.estimated_hours, weight_percent=m.weight_percent,
            status=(avance[m.id].status if m.id in avance else "pending"),
            hours_spent=(avance[m.id].hours_spent if m.id in avance else None),
            evidence_url=(avance[m.id].evidence_url if m.id in avance else None),
            notes=(avance[m.id].notes if m.id in avance else None),
            progress_id=(avance[m.id].id if m.id in avance else None),
            validated=bool(m.id in avance and avance[m.id].status == "validated"),
        ) for m in mods],
    )


def validar(db: Session, user: CurrentUser, progress_id: int) -> dict:
    fila = db.get(StudyProgress, progress_id)
    insc = db.get(StudyEnrollment, fila.enrollment_id) if fila else None
    # Otra organizacion: 404, no 403.
    if fila is None or insc is None or insc.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Avance no encontrado")
    if insc.user_id == user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No puedes validar tu propio avance.")
    if fila.status != "completed":
        raise HTTPException(status.HTTP_409_CONFLICT, "Solo se valida un módulo marcado como completado.")
    fila.status = "validated"
    fila.validated_by = user.id
    fila.validated_at = utcnow()
    AuditService(db).record(
        organization_id=user.organization_id, action="validate", entity_type="study_progress",
        entity_id=str(fila.id), user_id=user.id,
    )
    db.commit()
    return {"id": fila.id, "status": fila.status}


def editar_plan(db: Session, user: CurrentUser, plan_id: int, payload: PlanEditar) -> PlanDetalle:
    p = _plan_de_org(db, user, plan_id)
    cambios = {}
    for campo in payload.model_fields_set:
        valor = getattr(payload, campo)
        if campo in ("provider", "audience") and valor is None:
            continue  # No admiten vacío: se ignora en vez de romper la restricción.
        cambios[campo] = valor
        setattr(p, campo, valor)
    AuditService(db).record(
        organization_id=user.organization_id, action="update", entity_type="study_plan",
        entity_id=str(p.id), user_id=user.id, metadata_json=json.dumps({"campos": sorted(cambios)}))
    db.commit()
    return ver_plan(db, user, p.id)


def editar_modulo(db: Session, user: CurrentUser, module_id: int, payload: ModuloEditar) -> ModuloOut:
    m = db.get(StudyModule, module_id)
    plan = db.get(StudyPlan, m.plan_id) if m else None
    if m is None or plan is None or plan.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Módulo no encontrado")
    m.resource_url = payload.resource_url
    AuditService(db).record(
        organization_id=user.organization_id, action="update", entity_type="study_module",
        entity_id=str(m.id), user_id=user.id)
    db.commit()
    return _modulo_out(m, True)


def asignar(db: Session, user: CurrentUser, plan_id: int, payload: AsignarIn) -> InscripcionOut:
    plan = _plan_de_org(db, user, plan_id)
    # Un admin limitado a ciertas líneas solo asigna a las personas que ve.
    persona = db.scalar(solo_personas(db, select(User).where(
        User.id == payload.user_id, User.organization_id == user.organization_id,
        User.is_active == True), User.id))  # noqa: E712
    if persona is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Persona no encontrada")
    rol = persona.role_code.value if hasattr(persona.role_code, "value") else str(persona.role_code)
    es_cliente = rol == RoleCode.CLIENT.value
    if es_cliente and plan.audience == "colaborador":
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta ruta es solo para colaboradores")
    if not es_cliente and plan.audience == "cliente":
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta ruta es solo para clientes")
    if _inscrito(db, persona.id, plan.id, user.organization_id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya sigue esta ruta")
    insc = StudyEnrollment(
        organization_id=user.organization_id, user_id=persona.id, plan_id=plan.id,
        started_at=date.today(), target_date=payload.target_date, weekly_hours=payload.weekly_hours)
    db.add(insc)
    _guardar_o_409(db, "Ya sigue esta ruta")
    AuditService(db).record(
        organization_id=user.organization_id, action="assign", entity_type="study_enrollment",
        entity_id=str(insc.id), user_id=user.id,
        metadata_json=json.dumps({"plan_id": plan.id, "asignada_a": persona.id}))
    db.commit()
    return _out(db, insc, plan)


def pedir_acceso(db: Session, user: CurrentUser, plan_id: int, payload: PedidoIn) -> PedidoOut:
    plan = _plan_de_org(db, user, plan_id)
    if not plan.repository_url:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Esta ruta no tiene repositorio")
    if not _inscrito(db, user.id, plan.id, user.organization_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Inscríbete en la ruta para pedir acceso a su repositorio")
    ya = db.scalar(select(StudyRepoAccessRequest.id).where(
        StudyRepoAccessRequest.plan_id == plan.id, StudyRepoAccessRequest.user_id == user.id,
        StudyRepoAccessRequest.status == "pendiente"))
    if ya is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya tienes un pedido pendiente para esta ruta")
    x = StudyRepoAccessRequest(organization_id=user.organization_id, plan_id=plan.id, user_id=user.id,
                               github_user=payload.github_user, note=(payload.note or "").strip() or None,
                               status="pendiente")
    db.add(x)
    _guardar_o_409(db, "Ya tienes un pedido pendiente para esta ruta")
    AuditService(db).record(
        organization_id=user.organization_id, action="study_repository_access.requested",
        entity_type="study_repo_access_requests", entity_id=str(x.id), user_id=user.id)
    db.commit()
    return _pedido_out(db, x)


def ver_pedidos(db: Session, user: CurrentUser) -> list[PedidoOut]:
    q = select(StudyRepoAccessRequest).where(StudyRepoAccessRequest.organization_id == user.organization_id)
    if not _instructor(db, user):
        q = q.where(StudyRepoAccessRequest.user_id == user.id)
    return [_pedido_out(db, x) for x in db.scalars(q.order_by(StudyRepoAccessRequest.id.desc()).limit(200)).all()]


def responder_pedido(db: Session, user: CurrentUser, request_id: int, payload: PedidoRespuesta) -> PedidoOut:
    x = db.scalar(select(StudyRepoAccessRequest).where(
        StudyRepoAccessRequest.id == request_id,
        StudyRepoAccessRequest.organization_id == user.organization_id).with_for_update())
    if x is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pedido no encontrado")
    if x.status != "pendiente":
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese pedido ya fue respondido")
    # Un instructor no se aprueba a sí mismo: lo responde otro.
    if x.user_id == user.id and user.role != RoleCode.SUPER_ADMIN.value:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tu propio pedido lo responde otro instructor")
    x.status, x.resolved_by, x.resolved_at = payload.status, user.id, utcnow()
    AuditService(db).record(
        organization_id=user.organization_id, action=f"study_repository_access.{payload.status}",
        entity_type="study_repo_access_requests", entity_id=str(x.id), user_id=user.id)
    db.commit()
    return _pedido_out(db, x)
