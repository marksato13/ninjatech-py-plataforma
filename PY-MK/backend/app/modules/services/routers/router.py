from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user_optional, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import familias_de, limite
from app.common.modulos_persona import apagados, exigir_destino
from app.common.rate_limit import rate_limit
from app.db.models.area import Area
from app.db.models.business_line import BusinessLine
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.project import Project
from app.db.models.project_type import ProjectType
from app.db.models.service import Service
from app.db.models.service_request import ServiceRequest
from app.db.models.service_revision import ServiceRevision
from app.db.models.workflow_template import WorkflowTemplateVersion
from app.db.models.enums import ProjectStatus, RoleCode, ServiceRequestStatus
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.services import revisiones
from app.modules.services.schemas import (
    ServiceArea,
    ServiceCreate,
    ServiceRead,
    ServiceRequestConvert,
    ServiceRequestCreate,
    ServiceRequestRead,
    ServiceRequestUpdate,
)

router = APIRouter(prefix="/services", tags=["services"])


@router.get("/", response_model=list[ServiceRead])
def list_services(
    current_user: CurrentUser | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> list[ServiceRead]:
    """Catalogo de servicios.

    - Staff: todos los de su organizacion, tambien inactivos (los administra).
    - Cliente: los activos y publicos de su organizacion.
    - Sin sesion (sitio web): solo los activos y publicos.
    """
    stmt = select(Service).order_by(Service.id)
    staff = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    if current_user is not None and current_user.role in staff:
        stmt = stmt.where(Service.organization_id == current_user.organization_id)
    else:
        stmt = stmt.where(Service.active.is_(True), Service.is_public.is_(True))
        if current_user is not None:
            stmt = stmt.where(Service.organization_id == current_user.organization_id)
    if current_user is not None and "services" in apagados(db, current_user):
        return [ServiceRead(id=s.id, title=s.title, slug="", is_public=s.is_public, active=s.active) for s in db.scalars(stmt)]
    return [ServiceRead.model_validate(item) for item in db.scalars(stmt).all()]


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


@router.post("/", response_model=ServiceRead, status_code=status.HTTP_201_CREATED)
def create_service(
    payload: ServiceCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ServiceRead:
    # La organizacion sale de la sesion; lo que envie el cuerpo se ignora.
    service = Service(**payload.model_dump(), organization_id=current_user.organization_id)
    if payload.area_id is not None:
        _assign_area(db, current_user, service, payload.area_id)
    # Publicar es del super_admin: lo que un admin crea como publico nace interno y con esa version por aprobar.
    por_aprobar = revisiones.contenido(service) if service.is_public and current_user.role != RoleCode.SUPER_ADMIN.value else None
    if por_aprobar:
        service.is_public = False
    db.add(service)
    # flush y no commit: record() confirma el alta y su auditoria juntas.
    db.flush()
    if por_aprobar:
        revisiones.nueva(db, service, current_user.id, "submitted", por_aprobar)
    AuditService(db).record(
        current_user.organization_id,
        "service.created",
        "services",
        str(service.id),
        current_user.id,
    )
    db.refresh(service)
    return ServiceRead.model_validate(service)


@router.patch("/{service_id}/area", response_model=ServiceRead)
def assign_service_area(
    service_id: int,
    payload: ServiceArea,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)),
    db: Session = Depends(get_db),
) -> ServiceRead:
    """Completa un servicio sin área sin reclasificar los que ya se utilizan."""
    service = db.scalar(select(Service).where(
        Service.id == service_id, Service.organization_id == current_user.organization_id).with_for_update())
    if service is None:
        raise HTTPException(404, "Servicio no encontrado")
    if service.area_id is not None:
        raise HTTPException(409, "El servicio ya tiene un área. Actualiza el catálogo.")
    _assign_area(db, current_user, service, payload.area_id)
    db.flush()
    AuditService(db).record(current_user.organization_id, "service.area_assigned", "services",
                            str(service.id), current_user.id, metadata_json=f'{{"area_id":{service.area_id}}}')
    db.refresh(service)
    return ServiceRead.model_validate(service)


@router.delete("/{service_id}")
def delete_service(
    service_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    service = Repository(db).get_by_id(Service, service_id)
    if not service:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")
    if service.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")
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


@router.get("/requests", response_model=list[ServiceRequestRead])
def list_service_requests(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.CLIENT.value)
    ),
    db: Session = Depends(get_db),
) -> list[ServiceRequestRead]:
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


# Auditoria 2026-11-25 (B3): formulario publico sin sesion.
public_request_limit = rate_limit(max_requests=5, window_seconds=3600, name="service-request")


@router.post(
    "/requests",
    response_model=ServiceRequestRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(public_request_limit)],
)
def create_service_request(
    payload: ServiceRequestCreate,
    db: Session = Depends(get_db),
    current_user: CurrentUser | None = Depends(get_current_user_optional),
) -> ServiceRequestRead:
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


@router.patch("/requests/{request_id}", response_model=ServiceRequestRead)
def update_service_request(
    request_id: int,
    payload: ServiceRequestUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ServiceRequestRead:
    req = Repository(db).get_by_id(ServiceRequest, request_id)
    service = db.get(Service, req.service_id) if req else None
    # A4: la solicitud de otra organizacion no existe para este admin.
    if not req or not service or service.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    try:
        req.status = ServiceRequestStatus(payload.status)
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Estado no válido: {payload.status}")
    db.commit()
    db.refresh(req)
    return _para_equipo(req)


@router.post(
    "/requests/{request_id}/convert",
    response_model=ServiceRequestRead,
    status_code=status.HTTP_201_CREATED,
)
def convert_service_request(
    request_id: int,
    payload: ServiceRequestConvert,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ServiceRequestRead:
    """Solicitud aprobada -> proyecto (auditoria funcional A6).

    Cierra el embudo lead -> cliente -> solicitud -> proyecto: crea el proyecto con
    el servicio y el area de la solicitud, la enlaza y la cierra. Igual que el alta
    manual de proyectos: sin colaboradores el proyecto nace en `planning`.
    """
    exigir_destino(db, current_user, "projects", editar=True)
    exigir_destino(db, current_user, "clients")
    req = db.scalar(select(ServiceRequest).where(ServiceRequest.id == request_id).with_for_update())
    service = db.get(Service, req.service_id) if req else None
    if not req or not service or service.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if req.project_id is not None:
        raise HTTPException(status_code=409, detail="La solicitud ya se convirtió en proyecto")
    if not service.area_id:
        raise HTTPException(status_code=400, detail="The service has no area (Ninja Sec / Ninja Dev)")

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
    db.commit()
    db.refresh(req)
    AuditService(db).record(
        current_user.organization_id,
        "service_request.converted",
        "service_requests",
        str(req.id),
        current_user.id,
    )
    return _para_equipo(req)


def _para_equipo(req: ServiceRequest) -> ServiceRequestRead:
    vista = ServiceRequestRead.model_validate(req)
    vista.line_id = req.service.line_id
    return vista


def _client_id_of(db: Session, current_user: CurrentUser) -> int | None:
    profile = db.scalar(select(ClientProfile).where(ClientProfile.user_id == current_user.id))
    return profile.client_id if profile else None
