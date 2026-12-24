import json

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.common.accesos import de_persona
from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import gestiona, limite
from app.common.project_visibility import private_projects
from app.common.modulos_persona import apagados
from app.db.base import Base
from app.db.models.area import Area
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_type import ProjectType
from app.db.models.product import Product
from app.db.models.enums import ProjectStatus, RoleCode
from app.db.models.service import Service
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.projects.schemas.project import ProjectSummary
from app.modules.projects.schemas import (
    ProjectClientAssign,
    ProjectCreate,
    ProjectRead,
    ProjectUpdate,
)

router = APIRouter(prefix="/projects", tags=["projects"])

# Lo que se perdería (o impediría el borrado) al eliminar un proyecto.
_CON_DATOS = {
    "project_members": "equipo", "project_docs": "documentos", "project_tasks": "tareas",
    "payment_milestones": "pagos", "acceptance_cases": "pruebas de aceptación",
    "requirement_versions": "requisitos", "work_windows": "ventanas", "project_updates": "avances",
    "project_requirements": "habilidades", "project_recommendations": "recomendaciones", "project_devices": "equipos",
    "project_repositories": "repositorios", "project_plans": "plan", "project_evidence": "evidencias",
    "work_order_projects": "órdenes de trabajo", "project_messages": "mensajes del buzón", "alliance_assignments": "alianzas",
}


def _cliente_propio_o_404(db: Session, current_user: CurrentUser, client_id: int) -> Client:
    client = db.scalar(
        select(Client).where(
            Client.id == client_id,
            Client.organization_id == current_user.organization_id,
        )
    )
    if not client:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    return client


def project_response(project: Project, can_view_budget: bool) -> ProjectRead:
    result = ProjectRead.model_validate(project)
    return result if can_view_budget else result.model_copy(update={"budget_label": None})


@router.get("/summaries/available", response_model=list[ProjectSummary])
def available_summaries(
    current_user: CurrentUser = Depends(require_roles(RoleCode.ADMIN.value, RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
):
    """Solo nombre y texto aprobado, sin identificadores para abrir el detalle."""
    if current_user.role != RoleCode.ADMIN.value or "projects" in apagados(db, current_user):
        return []
    p = Project.__table__.c
    stmt = select(p.name, p.admin_summary.label("summary")).where(
        p.organization_id == current_user.organization_id,
        p.id.in_(private_projects(current_user.id, current_user.organization_id)),
    )
    if (scope := limite(db)) is not None:
        stmt = stmt.where(p.line_id.in_(scope.lineas))
    return db.execute(stmt.order_by(p.name, p.id)).mappings().all()


@router.get("/", response_model=list[ProjectRead])
def list_projects(
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ProjectRead]:
    if current_user.role == RoleCode.CLIENT.value:
        profile = db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == current_user.id)
        )
        if not profile:
            return []
        stmt = select(Project).where(Project.client_id == profile.client_id)
    elif current_user.role == RoleCode.COLLABORATOR.value:
        stmt = (
            select(Project)
            .join(ProjectMember, ProjectMember.project_id == Project.id)
            .where(ProjectMember.user_id == current_user.id)
        )
    else:
        stmt = select(Project).where(
            Project.organization_id == current_user.organization_id
        )
    if "projects" in apagados(db, current_user):
        return [ProjectRead(id=p.id, organization_id=p.organization_id, name=p.name, status="") for p in db.scalars(stmt)]
    can_view_budget = de_persona(db, current_user).puede("projects.view_budget")
    result = [project_response(item, can_view_budget) for item in db.scalars(stmt)]
    if current_user.role in (RoleCode.CLIENT.value, RoleCode.COLLABORATOR.value):
        for item in result:
            item.admin_summary = None
    return result


@router.post("/", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    if payload.organization_id != current_user.organization_id:
        raise HTTPException(status_code=403, detail="No tienes acceso a esa organización")
    if not payload.project_type_id:
        raise HTTPException(status_code=400, detail="Falta el tipo de proyecto")
    if not payload.service_id and not payload.product_id:
        raise HTTPException(status_code=400, detail="Elige un servicio o un producto")

    project_type = db.scalar(
        select(ProjectType).where(ProjectType.id == payload.project_type_id)
    )
    if not project_type:
        raise HTTPException(status_code=404, detail="Tipo de proyecto no encontrado")

    if payload.client_id is not None:
        _cliente_propio_o_404(db, current_user, payload.client_id)

    area_id = None
    service_id = payload.service_id
    product_id = payload.product_id

    if service_id:
        service = db.scalar(
            select(Service).where(
                Service.id == service_id,
                Service.organization_id == current_user.organization_id,
            )
        )
        if not service:
            raise HTTPException(status_code=404, detail="Servicio no encontrado")
        area_id = service.area_id

    if product_id:
        product = db.scalar(
            select(Product).where(
                Product.id == product_id,
                Product.organization_id == current_user.organization_id,
            )
        )
        if not product:
            raise HTTPException(status_code=404, detail="Producto no encontrado")
        area_id = area_id or product.area_id

    # Area elegida en el alta (Ninja Sec / Ninja Dev). Manda sobre la del servicio
    # o el producto; antes se ignoraba y un servicio sin area impedia crear el
    # proyecto. Vale un area propia o una global (organization_id NULL, del seed);
    # la de otra organizacion responde 404, igual que una inexistente.
    if payload.area_id is not None:
        area = db.scalar(
            select(Area).where(
                Area.id == payload.area_id,
                (Area.organization_id == current_user.organization_id) | Area.organization_id.is_(None),
            )
        )
        if not area:
            raise HTTPException(status_code=404, detail="Área no encontrada")
        if not area.is_active:
            raise HTTPException(status_code=400, detail="El área está desactivada")
        area_id = area.id

    if not area_id:
        raise HTTPException(status_code=400, detail="No se pudo determinar el área")

    try:
        status_value = ProjectStatus(payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Estado no válido") from exc

    if status_value == ProjectStatus.ACTIVE:
        raise HTTPException(
            status_code=400,
            detail="Un proyecto no puede estar activo sin nadie asignado",
        )

    if payload.budget_label is not None and not de_persona(db, current_user).puede("projects.view_budget"):
        raise HTTPException(status_code=403, detail="No tienes permiso para esto")

    project = Project(
        organization_id=payload.organization_id,
        admin_summary=payload.admin_summary,
        budget_label=payload.budget_label,
        client_id=payload.client_id,
        project_type_id=payload.project_type_id,
        area_id=area_id,
        service_id=service_id,
        product_id=product_id,
        name=payload.name,
        description=payload.description,
        status=status_value,
        start_date=payload.start_date,
        end_date=payload.end_date,
    )
    db.add(project)
    db.flush()
    if payload.admin_summary is not None:
        db.add(ProjectMember(project_id=project.id, user_id=current_user.id, role_in_project="Responsable"))
        db.flush()
    # record() hace el commit: el proyecto y su auditoría se guardan juntos.
    AuditService(db).record(
        current_user.organization_id,
        "project.created",
        "projects",
        str(project.id),
        current_user.id,
        metadata_json=json.dumps({"client_id": project.client_id}),
    )
    db.refresh(project)
    return project_response(project, de_persona(db, current_user).puede("projects.view_budget"))


@router.put("/{project_id}/client", response_model=ProjectRead)
def assign_project_client(
    project_id: int,
    payload: ProjectClientAssign,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    """Asigna el cliente de un proyecto que no tiene. No permite cambiarlo.

    Cambiarlo entregaría al nuevo cliente los documentos y pagos del anterior.
    """
    project = db.scalar(
        select(Project).where(
            Project.id == project_id,
            Project.organization_id == current_user.organization_id,
        )
    )
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    if not gestiona(db, project):
        raise HTTPException(status_code=403, detail="Solo lo asigna quien lleva la línea del proyecto")
    client = _cliente_propio_o_404(db, current_user, payload.client_id)

    # La condición va en el UPDATE: con dos asignaciones a la vez, solo gana una.
    asignado = db.execute(
        update(Project)
        .where(
            Project.id == project.id,
            Project.organization_id == current_user.organization_id,
            Project.client_id.is_(None),
        )
        .values(client_id=client.id)
        .execution_options(synchronize_session=False)
    )
    if asignado.rowcount != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="El proyecto ya tiene cliente y no se puede cambiar")
    AuditService(db).record(
        current_user.organization_id,
        "project.client_assigned",
        "projects",
        str(project.id),
        current_user.id,
        metadata_json=json.dumps({"client_id": client.id}),
    )
    db.refresh(project)
    return project_response(project, de_persona(db, current_user).puede("projects.view_budget"))


@router.get("/{project_id}", response_model=ProjectRead)
def get_project(
    project_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    project = Repository(db).get_by_id(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    if current_user.role == RoleCode.CLIENT.value:
        profile = db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == current_user.id)
        )
        if not profile or project.client_id != profile.client_id:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    elif current_user.role == RoleCode.COLLABORATOR.value:
        membership = db.scalar(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id,
                ProjectMember.user_id == current_user.id,
            )
        )
        if not membership:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    else:
        if project.organization_id != current_user.organization_id:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    can_manage_team = current_user.role in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value) and gestiona(db, project)
    result = project_response(project, de_persona(db, current_user).puede("projects.view_budget"))
    result.can_manage_team = can_manage_team
    if current_user.role in (RoleCode.CLIENT.value, RoleCode.COLLABORATOR.value):
        result.admin_summary = None
    return result


@router.delete("/{project_id}")
def delete_project(
    project_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    project = Repository(db).get_by_id(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    if project.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    if not gestiona(db, project):
        raise HTTPException(status_code=403, detail="Solo lo elimina quien lleva la línea del proyecto")
    db.execute(select(Project.id).where(Project.id == project.id).with_for_update())
    tablas = Base.metadata.tables
    con = [nombre for t, nombre in _CON_DATOS.items()
           if db.execute(select(tablas[t].c.project_id).where(tablas[t].c.project_id == project.id).limit(1)).first()]
    if con:
        raise HTTPException(status_code=409, detail=f"El proyecto tiene {', '.join(con)}. Ponlo en Completado o quita antes esos datos.")
    db.delete(project)
    db.flush()
    AuditService(db).record(
        current_user.organization_id, "project.deleted", "projects", str(project_id), current_user.id,
    )
    return {"message": "Project deleted"}


@router.put("/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int,
    payload: ProjectUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    project = Repository(db).get_by_id(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    if project.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    if "budget_label" in payload.model_fields_set and not de_persona(db, current_user).puede("projects.view_budget"):
        raise HTTPException(status_code=403, detail="No tienes permiso para esto")

    if payload.status:
        try:
            status_value = ProjectStatus(payload.status)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Estado no válido") from exc
        if status_value == ProjectStatus.ACTIVE:
            member_exists = db.scalar(
                select(ProjectMember).where(ProjectMember.project_id == project.id)
            )
            if not member_exists:
                raise HTTPException(
                    status_code=400,
                    detail="Un proyecto no puede estar activo sin nadie asignado",
                )
        cambia_estado = project.status != status_value
        project.status = status_value
    else:
        cambia_estado = False

    datos = payload.model_dump(exclude_unset=True, exclude={"status"})
    if "admin_summary" in datos and current_user.role != RoleCode.SUPER_ADMIN.value:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo el superadmin cambia la visibilidad")
    # Enviar vacío borra lo opcional; el nombre, el tipo y el área no admiten vacío.
    datos = {k: v for k, v in datos.items() if v is not None or k not in ("name", "project_type_id", "area_id")}
    if datos.get("project_type_id") is not None and not db.scalar(select(ProjectType.id).where(
        ProjectType.id == datos["project_type_id"],
        (ProjectType.organization_id == current_user.organization_id) | ProjectType.organization_id.is_(None),
    )):
        raise HTTPException(status_code=404, detail="Tipo de proyecto no encontrado")
    if datos.get("area_id") is not None and datos["area_id"] != project.area_id and not db.scalar(select(Area.id).where(
        Area.id == datos["area_id"], Area.is_active.is_(True),
        (Area.organization_id == current_user.organization_id) | Area.organization_id.is_(None),
    )):
        raise HTTPException(status_code=404, detail="Área no encontrada")
    for campo, modelo in (("service_id", Service), ("product_id", Product)):
        if datos.get(campo) is not None and not db.scalar(select(modelo.id).where(
            modelo.id == datos[campo], modelo.organization_id == current_user.organization_id,
        )):
            raise HTTPException(status_code=404, detail="Servicio no encontrado" if modelo is Service else "Producto no encontrado")
    final = {k: datos.get(k, getattr(project, k)) for k in ("service_id", "product_id", "start_date", "end_date")}
    if ("service_id" in datos or "product_id" in datos) and not final["service_id"] and not final["product_id"]:
        raise HTTPException(status_code=422, detail="El proyecto necesita un servicio o un producto")
    if ("start_date" in datos or "end_date" in datos) and final["start_date"] and final["end_date"] and (
        final["end_date"] < final["start_date"]
    ):
        raise HTTPException(status_code=422, detail="El fin no puede ser anterior al inicio")
    cambios = sorted(k for k, v in datos.items() if getattr(project, k) != v)
    for k in cambios:
        setattr(project, k, datos[k])
    if cambia_estado:
        cambios.append("status")

    db.add(project)
    if cambios:
        # record() hace el commit: el cambio y su auditoría se guardan juntos.
        AuditService(db).record(
            current_user.organization_id, "project.updated", "projects", str(project.id), current_user.id,
            metadata_json=json.dumps({"fields": cambios}),
        )
    db.refresh(project)
    return project_response(project, de_persona(db, current_user).puede("projects.view_budget"))
