"""Reglas de los servicios y de sus solicitudes, hasta convertirlas en proyecto."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.filtro_lineas import familias_de, limite
from app.common.modulos_persona import apagados, exigir_destino
from app.db.models.area import Area
from app.db.models.business_line import BusinessLine
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.enums import ProjectStatus, RoleCode, ServiceRequestStatus
from app.db.models.project import Project
from app.db.models.project_type import ProjectType
from app.db.models.service import Service
from app.db.models.service_request import ServiceRequest
from app.db.models.service_revision import ServiceRevision
from app.db.models.workflow_template import WorkflowTemplateVersion
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.services import offers, revisiones
from app.modules.services.schemas.offer import OfferComponent, OfferRecord
from app.modules.services.schemas import (
    ServiceArea,
    ServiceCreate,
    ServiceRead,
    ServiceRequestConvert,
    ServiceRequestCreate,
    ServiceRequestRead,
    ServiceRequestUpdate,
)


def _assign_area(db: Session, user: CurrentUser, service: Service, area_id: int) -> None:
    area = db.scalar(select(Area).where(Area.id == area_id, or_(
        Area.organization_id == user.organization_id, Area.organization_id.is_(None))))
    if area is None:
        raise HTTPException(404, "Área no encontrada")
    if not area.is_active:
        raise HTTPException(409, "Esa área está desactivada")
    scope = limite(db)
    if scope and service.line_id is not None and service.line_id not in scope.lineas:
        raise HTTPException(404, "Servicio no encontrado")
    if scope and (not scope.lineas or (area.business_line and area.business_line not in familias_de(db, user))):
        raise HTTPException(403, "El área no pertenece a tus líneas")
    lines = select(BusinessLine).where(
        BusinessLine.organization_id == user.organization_id, BusinessLine.is_active.is_(True))
    if service.line_id is not None:
        line = db.scalar(lines.where(BusinessLine.id == service.line_id))
        if not line or (line.family and area.business_line and line.family != area.business_line):
            raise HTTPException(409, "La línea del servicio y el área no coinciden")
    elif area.business_line:
        # No mover solicitudes históricas a otra línea por una deducción ambigua.
        candidates = list(db.scalars(lines.where(BusinessLine.family == area.business_line).limit(2)))
        if len(candidates) == 1 and (not scope or candidates[0].id in scope.lineas):
            service.line_id = candidates[0].id
    service.area_id = area.id


def _para_equipo(req: ServiceRequest) -> ServiceRequestRead:
    vista = ServiceRequestRead.model_validate(req)
    vista.line_id = req.service.line_id
    return vista


def _client_id_of(db: Session, current_user: CurrentUser) -> int | None:
    profile = db.scalar(select(ClientProfile).where(ClientProfile.user_id == current_user.id))
    return profile.client_id if profile else None


def list_services(db: Session, current_user: CurrentUser | None) -> list[ServiceRead]:
    stmt = select(Service).order_by(Service.id)
    staff = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    if current_user is not None and current_user.role in staff:
        stmt = stmt.where(Service.organization_id == current_user.organization_id)
    else:
        stmt = stmt.where(Service.active.is_(True), Service.is_public.is_(True))
        if current_user is not None:
            stmt = stmt.where(Service.organization_id == current_user.organization_id)
    internal = current_user is not None and current_user.role in staff
    rows = [row for row in db.scalars(stmt) if internal or offers.in_window(row)]
    if current_user is not None and "services" in apagados(db, current_user):
        return [ServiceRead(id=s.id, title=s.title, slug="", is_public=s.is_public, active=s.active) for s in rows]
    visible = [ServiceRead.model_validate(item) for item in rows]
    if internal:
        for item, row in zip(visible, rows):
            data = row.offer_details or {}
            item.readiness = data.get("readiness")
            item.training_goal = data.get("training_goal")
            item.tools = data.get("tools") or None
    else:
        for item in visible:
            item.line_id = None
    return visible


def _compose_package(db: Session, user: CurrentUser, package: Service, payload: ServiceCreate) -> str:
    """Crea solo las fichas elegidas. El alta y la auditoría se confirman juntas."""
    if (payload.offer_type != "package" or payload.active or payload.is_public
            or payload.readiness not in ("training", "pilot")):
        raise HTTPException(422, "Prepara el paquete como piloto interno o en formación")
    parts = payload.package_parts or []
    linked = [part.service_id for part in parts if part.service_id is not None]
    if len(linked) != len(set(linked)):
        raise HTTPException(422, "Un servicio solo puede aparecer una vez en el paquete")
    offers.lock_catalog(db, user.organization_id)
    # Resolver los identificadores antes de insertar. Nunca se infieren vínculos por nombre.
    if linked:
        check = OfferRecord(kind="package", components=[
            OfferComponent(service_id=sid, quantity=1, unit="servicio") for sid in linked
        ])
        offers.validate_components(db, user, package, check, active=False)
    created = {}
    for index, part in enumerate(parts):
        if new := part.new_service:
            child = Service(
                organization_id=user.organization_id, line_id=package.line_id, area_id=package.area_id,
                title=new.title, slug=new.slug, active=False, is_public=False,
                offer_details=dict(kind="service", tools=new.tools, training_goal=new.training_goal,
                                   readiness="training" if new.training_goal else "pilot"),
            )
            db.add(child)
            created[index] = child
    db.flush()
    components = [
        OfferComponent(service_id=part.service_id or created[i].id, quantity=part.quantity,
                       unit=part.unit, duration_months=part.duration_months)
        for i, part in enumerate(parts)
    ]
    details = OfferRecord(**package.offer_details, components=components)
    package.offer_details = offers.validate_components(db, user, package, details, active=False)
    return json.dumps({"created_components": [row.id for row in created.values()], "linked_components": linked})


def create_service(db: Session, current_user: CurrentUser, payload: ServiceCreate) -> ServiceRead:
    # La organizacion sale de la sesion; lo que envie el cuerpo se ignora.
    service = Service(**payload.model_dump(exclude={"package_parts", "offer_type", "tools", "training_goal", "readiness"}), organization_id=current_user.organization_id)
    if payload.offer_type:
        service.offer_details = {"kind": payload.offer_type}
    if payload.readiness or payload.tools or payload.training_goal:
        readiness = payload.readiness or ("available" if service.active else "paused")
        if readiness == "training" and not (payload.training_goal or "").strip():
            raise HTTPException(422, "Define una meta antes de guardar la formación")
        service.offer_details = dict(kind=offers.kind_of(service), readiness=readiness,
                                     tools=payload.tools, training_goal=payload.training_goal)
        if readiness != "available":
            service.active = service.is_public = False
        elif not service.active:
            raise HTTPException(422, "Una oferta disponible debe estar activa")
    if offers.kind_of(service) == "package":
        # Primero compone el paquete en el editor y luego envíalo a revisión.
        service.is_public = False
    if payload.area_id is not None:
        _assign_area(db, current_user, service, payload.area_id)
    # Publicar es del super_admin: lo que un admin crea como publico nace interno y con esa version por aprobar.
    por_aprobar = revisiones.contenido(service) if service.is_public and current_user.role != RoleCode.SUPER_ADMIN.value else None
    if por_aprobar:
        service.is_public = False
    # flush y no commit: record() confirma el alta y su auditoria juntas.
    try:
        metadata = _compose_package(db, current_user, service, payload) if payload.package_parts else None
        db.add(service)
        db.flush()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        if payload.package_parts:
            raise HTTPException(409, "Ya existe el paquete o una de sus fichas. Revisa el nombre y los vínculos.") from None
        raise HTTPException(409, "Ya existe un servicio con ese nombre. Usa otro.") from None
    if por_aprobar:
        revisiones.nueva(db, service, current_user.id, "submitted", por_aprobar)
    AuditService(db).record(
        current_user.organization_id,
        "service.created",
        "services",
        str(service.id),
        current_user.id,
        metadata_json=metadata,
    )
    db.refresh(service)
    item = ServiceRead.model_validate(service)
    item.readiness = (service.offer_details or {}).get("readiness") or ("available" if service.active else "paused")
    item.training_goal, item.tools = payload.training_goal, payload.tools
    return item


def assign_service_area(
    db: Session,
    current_user: CurrentUser,
    service_id: int,
    payload: ServiceArea,
) -> ServiceRead:
    offers.lock_catalog(db, current_user.organization_id)
    service = db.scalar(select(Service).where(
        Service.id == service_id, Service.organization_id == current_user.organization_id).with_for_update())
    if service is None:
        raise HTTPException(404, "Servicio no encontrado")
    if service.area_id is not None:
        raise HTTPException(409, "El servicio ya tiene un área. Actualiza el catálogo.")
    before = service.line_id
    _assign_area(db, current_user, service, payload.area_id)
    if before != service.line_id:
        draft = revisiones.abierta(db, service)
        linked = (service.offer_details or {}).get("components") or (draft and (draft.offer_details or {}).get("components"))
        if linked or offers.dependents(db, service):
            raise HTTPException(409, "Desvincula la composición antes de cambiar la línea del servicio")
    db.flush()
    AuditService(db).record(current_user.organization_id, "service.area_assigned", "services",
                            str(service.id), current_user.id, metadata_json=f'{{"area_id":{service.area_id}}}')
    db.refresh(service)
    return ServiceRead.model_validate(service)


def delete_service(db: Session, current_user: CurrentUser, service_id: int) -> dict[str, str]:
    offers.lock_catalog(db, current_user.organization_id)
    service = Repository(db).get_by_id(Service, service_id)
    if not service:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")
    if service.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")
    if offers.dependents(db, service):
        raise HTTPException(409, "Desvincula el servicio de sus paquetes antes de eliminarlo")
    en_uso = "Ese servicio está en uso: desactívalo en lugar de borrarlo"
    if db.scalar(select(WorkflowTemplateVersion.id).where(WorkflowTemplateVersion.service_id == service_id).limit(1)):
        raise HTTPException(status_code=409, detail=en_uso)
    db.execute(delete(ServiceRevision).where(ServiceRevision.service_id == service_id))
    db.delete(service)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=en_uso) from None
    AuditService(db).record(
        current_user.organization_id,
        "service.deleted",
        "services",
        str(service_id),
        current_user.id,
    )
    return {"message": "Service deleted"}


def list_service_requests(db: Session, current_user: CurrentUser) -> list[ServiceRequestRead]:
    stmt = (
        select(ServiceRequest)
        .join(Service, ServiceRequest.service_id == Service.id)
        .where(Service.organization_id == current_user.organization_id)
    )
    if current_user.role == RoleCode.CLIENT.value:
        # Auditoria 2026-11-25 (A3): antes se filtraba por requester_email, un
        # dato que escribe cualquiera en el formulario publico. Asi un anonimo
        # podia plantar un mensaje (phishing) en el portal de un cliente real.
        # Ahora el cliente solo ve lo enlazado a SU client_id.
        client_id = _client_id_of(db, current_user)
        if client_id is None:
            return []
        stmt = stmt.where(ServiceRequest.client_id == client_id)
        return [ServiceRequestRead.model_validate(item) for item in db.scalars(stmt).all()]
    return [_para_equipo(item) for item in db.scalars(stmt).all()]


def create_service_request(
    db: Session,
    current_user: CurrentUser | None,
    payload: ServiceRequestCreate,
) -> ServiceRequestRead:
    # Solo se pide lo que esa persona ve en el catálogo.
    if payload.service_id not in {s.id for s in list_services(db, current_user) if s.active}:
        raise HTTPException(404, "Ese servicio no está disponible. Actualiza la página y elige otro.")
    target = db.get(Service, payload.service_id)
    if target is None or not offers.in_window(target):
        raise HTTPException(404, "Ese servicio no está disponible en la fecha actual")
    data = payload.model_dump()
    # El client_id nunca lo decide quien envia el formulario: un cliente con
    # sesion queda enlazado a su empresa y a su correo; un anonimo, a ninguna.
    data["client_id"] = None
    if current_user and current_user.role == RoleCode.CLIENT.value:
        data["client_id"] = _client_id_of(db, current_user)
        data["requester_email"] = current_user.email
    req = ServiceRequest(**{**data, "status": ServiceRequestStatus.NEW})
    db.add(req)
    db.commit()
    db.refresh(req)
    return ServiceRequestRead.model_validate(req)


def update_service_request(
    db: Session,
    current_user: CurrentUser,
    request_id: int,
    payload: ServiceRequestUpdate,
) -> ServiceRequestRead:
    req = db.scalar(select(ServiceRequest).where(ServiceRequest.id == request_id).with_for_update())
    service = db.get(Service, req.service_id) if req else None
    # A4: la solicitud de otra organizacion no existe para este admin.
    if not req or not service or service.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    try:
        nuevo = ServiceRequestStatus(payload.status)
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Estado no válido: {payload.status}")
    if req.project_id is not None and nuevo != ServiceRequestStatus.CLOSED:
        raise HTTPException(409, "La solicitud ya es un proyecto y no se puede reabrir")
    if nuevo != req.status:
        cambio = json.dumps({"before": req.status.value, "after": nuevo.value})
        req.status = nuevo
        AuditService(db).record(current_user.organization_id, "service_request.status_changed", "service_requests",
                                str(req.id), current_user.id, metadata_json=cambio)
        db.refresh(req)
    return _para_equipo(req)


def convert_service_request(
    db: Session,
    current_user: CurrentUser,
    request_id: int,
    payload: ServiceRequestConvert,
) -> ServiceRequestRead:
    exigir_destino(db, current_user, "projects", editar=True)
    exigir_destino(db, current_user, "clients")
    req = db.scalar(select(ServiceRequest).where(ServiceRequest.id == request_id).with_for_update())
    service = db.get(Service, req.service_id) if req else None
    if not req or not service or service.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if req.project_id is not None:
        raise HTTPException(status_code=409, detail="La solicitud ya se convirtió en proyecto")
    if req.status == ServiceRequestStatus.CLOSED:
        raise HTTPException(409, "La solicitud está cerrada. Vuelve a abrirla antes de convertirla.")
    if not service.area_id:
        raise HTTPException(status_code=400, detail="Asigna un área al servicio antes de convertir la solicitud")

    client_id = req.client_id or payload.client_id
    if client_id is None:
        raise HTTPException(status_code=422, detail="Falta indicar el cliente")
    client = db.scalar(
        select(Client).where(Client.id == client_id, Client.organization_id == current_user.organization_id)
    )
    if not client:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    project_type = db.get(ProjectType, payload.project_type_id)
    # Los tipos de proyecto son globales (sin organizacion) o de una organizacion.
    if not project_type or project_type.organization_id not in (None, current_user.organization_id):
        raise HTTPException(status_code=404, detail="Tipo de proyecto no encontrado")
    if not project_type.is_active:
        raise HTTPException(409, "Ese tipo de proyecto está desactivado. Elige otro.")

    project = Project(
        organization_id=current_user.organization_id,
        client_id=client.id,
        project_type_id=payload.project_type_id,
        area_id=service.area_id,
        service_id=service.id,
        name=payload.name or f"{service.title} · {client.company_name}"[:160],
        description=payload.description or (req.message[:255] if req.message else None),
        status=ProjectStatus.PLANNING,
    )
    db.add(project)
    db.flush()
    req.project_id = project.id
    req.client_id = client.id
    req.status = ServiceRequestStatus.CLOSED
    # record() confirma el proyecto, el enlace y su auditoría juntos.
    db.flush()
    AuditService(db).record(
        current_user.organization_id,
        "service_request.converted",
        "service_requests",
        str(req.id),
        current_user.id,
    )
    db.refresh(req)
    return _para_equipo(req)
