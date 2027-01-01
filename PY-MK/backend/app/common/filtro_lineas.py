"""Cada admin ve solo los datos de sus líneas.

Se aplica en la sesión, no ruta a ruta: toda consulta ORM que haga la petición de
un admin con líneas limitadas sale ya filtrada, incluidas `get`, conteos y
relaciones. Una ruta nueva nace filtrada.

    super_admin                          todo
    admin con todas las líneas activas   todo, también lo que no tiene línea
    admin con algunas                    lo de esas líneas; varias se suman
    admin con ninguna                    nada
    admin asignado a un proyecto         además, ese proyecto
    organización sin líneas activas      no se filtra

A colaboradores y clientes no les afecta: los limita `alcance.py`.

Las condiciones usan tablas Core a propósito: dentro de ellas no se vuelve a
aplicar el filtro. Para una consulta que necesita verlo todo (un correlativo):
`.execution_options(todas_las_lineas=True)`.
"""

from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy import Select, and_, event, false, insert, or_, select, union
from sqlalchemy.orm import Session, with_loader_criteria

from app.db.base import Base
from app.common.project_visibility import project_scope
from app.db.models.business_line import BusinessLine, ClientLine, UserLine
from app.db.models.client import Client
from app.db.models.enums import RoleCode
from app.db.models.lead import Lead
from app.db.models.project import Project
from app.db.models.project_idea import ProjectIdea
from app.db.models.report import AUTO_TEMPLATE
from app.db.models.service import Service
from app.db.models.support_ticket import SupportTicket
from app.db.models.work_order import WorkRequest

# Tienen línea propia.
CON_LINEA = frozenset({"projects", "project_ideas", "leads", "work_requests", "support_tickets", "job_applications"})

# Se ven si se ve aquello a lo que apuntan.
POR_PADRE: dict[str, tuple[str, str]] = {
    "acceptance_cases": ("project_id", "projects"),
    "acceptance_case_requirements": ("case_id", "acceptance_cases"),
    "estimates": ("project_id", "projects"),
    "estimate_items": ("estimate_id", "estimates"),
    "rate_cards": ("project_id", "projects"),
    "estimate_hours": ("project_id", "projects"),
    "estimate_batches": ("project_id", "projects"),
    "payment_milestones": ("project_id", "projects"),
    "project_devices": ("project_id", "projects"),
    "project_docs": ("project_id", "projects"),
    "project_doc_versions": ("document_id", "project_docs"),
    "project_evidence": ("project_id", "projects"),
    "project_members": ("project_id", "projects"),
    "project_plans": ("project_id", "projects"),
    "project_plan_steps": ("plan_id", "project_plans"),
    "project_recommendations": ("project_id", "projects"),
    "project_repositories": ("project_id", "projects"),
    "repository_access_requests": ("project_id", "projects"),
    "project_phases": ("project_id", "projects"),
    "project_requirements": ("project_id", "projects"),
    "project_tasks": ("project_id", "projects"),
    "alliance_assignments": ("project_id", "projects"),
    "alliance_profit_agreements": ("project_id", "projects"),
    "alliance_deliveries": ("assignment_id", "alliance_assignments"),
    "alliance_settlements": ("assignment_id", "alliance_assignments"),
    "project_messages": ("project_id", "projects"),
    "project_updates": ("project_id", "projects"),
    "requirement_versions": ("project_id", "projects"),
    "requirement_items": ("version_id", "requirement_versions"),
    "solution_projects": ("project_id", "projects"),
    "solution_leads": ("lead_id", "leads"),
    "work_windows": ("project_id", "projects"),
    "quotes": ("request_id", "work_requests"),
    "quote_items": ("quote_id", "quotes"),
    "work_orders": ("quote_id", "quotes"),
    "work_order_ratings": ("work_order_id", "work_orders"),
    "support_ticket_events": ("ticket_id", "support_tickets"),
    "ticket_links": ("ticket_id", "support_tickets"),
    "application_assignments": ("application_id", "job_applications"),
    "application_attachments": ("application_id", "job_applications"),
    "application_events": ("application_id", "job_applications"),
    "application_notes": ("application_id", "job_applications"),
    "application_reviews": ("application_id", "job_applications"),
    "client_contacts": ("client_id", "clients"),
    "client_sites": ("client_id", "clients"),
    "maintenance_agreements": ("system_id", "client_systems"),
    "client_system_deployments": ("system_id", "client_systems"),
    "client_system_environments": ("system_id", "client_systems"),
    # De seguridad: ver `_SEC`.
    "architecture_models": ("client_id", "clients"),
    "architecture_elements": ("model_id", "architecture_models"),
    "architecture_relationships": ("model_id", "architecture_models"),
    "audits": ("client_id", "clients"),
    "audit_program_items": ("audit_id", "audits"),
    "client_control_status": ("client_id", "clients"),
    "integrations": ("client_id", "clients"),
    "collection_snapshots": ("integration_id", "integrations"),
    "device_configs": ("device_id", "devices"),
    "device_connections": ("source_device_id", "devices"),
    "reports": ("client_id", "clients"),
    "report_runs": ("report_id", "reports"),
    "risk_assets": ("client_id", "clients"),
    "risks": ("client_id", "clients"),
    "risk_controls": ("risk_id", "risks"),
    "security_events": ("client_id", "clients"),
    "security_reviews": ("client_id", "clients"),
    "review_attachments": ("review_id", "security_reviews"),
    "review_checklist_items": ("review_id", "security_reviews"),
    "review_findings": ("review_id", "security_reviews"),
    "review_recommendations": ("review_id", "security_reviews"),
}

# Sin línea propia y solo de seguridad: en un cliente compartido no los ve quien solo es Dev.
_SEC = frozenset({
    "architecture_models", "audits", "client_control_status", "devices", "integrations", "reports", "risk_assets",
    "risks", "security_events", "security_reviews",
})

# De una persona: se ven si se ve a la persona.
POR_PERSONA = frozenset({
    "account_recovery", "client_notice_reads",
    "collaborator_profiles", "level_changes", "study_enrollments", "study_repo_access_requests", "task_reviews", "user_certifications", "user_skills",
})

# Con regla escrita en `condicion`.
ESPECIALES = frozenset({
    "clients", "client_systems", "client_services", "service_requests", "service_revisions", "devices", "work_events", "audit_logs", "dashboard_goals",
    "study_progress", "risk_threats", "risk_vulnerabilities", "project_links",
    "work_order_projects", "order_deliveries", "project_team_confirmations", "time_entries",
})

# Sin línea: solo para quien lo ve todo.
SOLO_TODO: frozenset[str] = frozenset()

# Catálogos, configuración y lo que hace falta para autenticar. `client_profiles` va aquí
# porque «usuarios sin empresa» se calcula por ausencia: filtrarla ofrecería los de otra línea.
LIBRES = frozenset({
    "organizations", "roles", "users", "user_lines", "user_module_blocks", "line_module_policies", "user_capabilities", "password_links", "revoked_sessions", "client_lines", "client_profiles", "business_lines", "areas",
    # La oficina enseña la planta entera de la organización, sin filtrar por
    # línea: su razón de ser es ver quién está disponible, y una planta donde
    # cada quien ve solo a los de su línea no sirve para eso. Va con `users`,
    # que tampoco se filtra. El aislamiento por `organization_id` sigue en el
    # router, que es donde toca.
    "office_presences",
    "project_types", "products", "services", "skills", "doc_types", "nav_visibility", "organization_alert_thresholds",
    "study_plans", "study_modules", "compliance_frameworks", "compliance_controls", "hardening_rules", "threats",
    "vulnerabilities", "netdoctor_issues", "catalog_devices", "catalog_device_links", "catalog_device_summaries",
    "cve_inventory_cache", "ip_reputation_cache", "solutions",
    "workflow_template_versions", "workflow_template_steps", "project_teams", "alliance_partners",
    # El editor comprueba el alcance del servicio y de las personas antes de consultar estos vínculos.
    "service_required_skills", "service_providers",
})

_T = Base.metadata.tables


class Limite:
    """Líneas de un admin limitado. Vive en `Session.info`."""

    def __init__(self, user_id: int, lineas: frozenset[int], sec: bool):
        self.user_id = user_id
        self.lineas = lineas
        self.sec = sec
        self.opciones = [
            with_loader_criteria(m.class_, self.condicion(m.local_table.name, m.class_), include_aliases=True)
            for m in Base.registry.mappers if m.local_table.name not in LIBRES
        ]

    def _ids(self, tabla: str, columna: str = "id") -> Select:
        return select(_T[tabla].c[columna]).where(self.condicion(tabla))

    def _clientes(self):
        """Con una línea suya, o con un proyecto, solicitud o ticket de una línea suya."""
        consultas = [select(_T["client_lines"].c.client_id).where(_T["client_lines"].c.line_id.in_(self.lineas))]
        for t in ("projects", "work_requests", "support_tickets"):
            consultas.append(select(_T[t].c.client_id).where(_T[t].c.line_id.in_(self.lineas),
                                                             _T[t].c.client_id.is_not(None)))
        return union(*consultas)

    def personas(self):
        """Él, quien comparte una línea y los usuarios de los clientes que ve."""
        return union(
            select(_T["users"].c.id).where(_T["users"].c.id == self.user_id),
            select(_T["user_lines"].c.user_id).where(_T["user_lines"].c.line_id.in_(self.lineas)),
            select(_T["client_profiles"].c.user_id).where(_T["client_profiles"].c.client_id.in_(self._clientes())),
        )

    def condicion(self, tabla: str, clase=None):
        """Sobre las columnas de la clase (para el ORM) o de la tabla (para las subconsultas)."""
        c = (lambda n: getattr(clase, n)) if clase is not None else (lambda n: _T[tabla].c[n])
        if tabla == "reports":
            # Las plantillas manuales de Sec conservan el filtro de cliente.
            # Una descarga interna de Tickets o Comercial también existe en Dev.
            automatico = c("template_name") == AUTO_TEMPLATE
            propio = and_(
                automatico, c("created_by") == self.user_id,
                or_(c("client_id").is_(None), c("client_id").in_(self._clientes())),
            )
            if not self.sec:
                return and_(propio, c("report_type").in_(("pipeline", "tickets")))
            return or_(propio, and_(
                c("template_name").is_distinct_from(AUTO_TEMPLATE),
                c("client_id").in_(self._clientes()),
            ))
        if tabla in _SEC and not self.sec:
            return c("id").in_(select(_T[tabla].c.id).where(false()))
        if tabla == "projects":
            # También los que tiene asignados, sean de la línea que sean. No abre su cliente: ver `_clientes`.
            m = _T["project_members"]
            return or_(c("line_id").in_(self.lineas),
                       c("id").in_(select(m.c.project_id).where(m.c.user_id == self.user_id)))
        if tabla in CON_LINEA:
            return c("line_id").in_(self.lineas)
        if tabla in POR_PADRE:
            columna, padre = POR_PADRE[tabla]
            if padre == "clients":
                return c(columna).in_(self._clientes())
            return c(columna).in_(self._ids(padre))
        if tabla in POR_PERSONA:
            return c("user_id").in_(self.personas())
        if tabla == "clients":
            return c("id").in_(self._clientes())
        if tabla == "client_systems":
            return or_(
                c("origin_project_id").in_(self._ids("projects")),
                and_(c("origin_project_id").is_(None), c("client_id").in_(self._clientes())),
            )
        if tabla == "client_services":
            return and_(c("client_id").in_(self._clientes()), c("service_id").in_(self._servicios()))
        if tabla == "service_requests":
            return c("service_id").in_(self._servicios())
        if tabla == "service_revisions":
            # Un servicio sin línea lo edita cualquier admin, igual que al asignarle área.
            s = _T["services"]
            return c("service_id").in_(select(s.c.id).where(or_(s.c.line_id.is_(None), s.c.line_id.in_(self.lineas))))
        if tabla == "devices":
            return or_(c("integration_id").in_(self._ids("integrations")), c("site_id").in_(self._ids("client_sites")))
        if tabla == "work_events":
            return or_(c("request_id").in_(self._ids("work_requests")), c("quote_id").in_(self._ids("quotes")),
                       c("work_order_id").in_(self._ids("work_orders")))
        if tabla == "project_team_confirmations":
            return and_(c("actor_id") == self.user_id, c("project_id").in_(self._ids("projects")))
        if tabla == "project_links":
            return and_(c("from_project_id").in_(self._ids("projects")), c("to_project_id").in_(self._ids("projects")))
        if tabla == "time_entries":
            # Horas de una tarea o una orden que ve. Si se borró, manda el proyecto al que se anotaron.
            return or_(
                c("task_id").in_(self._ids("project_tasks")), c("work_order_id").in_(self._ids("work_orders")),
                and_(c("task_id").is_(None), c("work_order_id").is_(None), c("project_id").in_(self._ids("projects"))),
            )
        if tabla in {"work_order_projects", "order_deliveries"}:
            return and_(c("work_order_id").in_(self._ids("work_orders")), c("project_id").in_(self._ids("projects")))
        if tabla in {"audit_logs", "dashboard_goals"}:
            return c("user_id") == self.user_id
        if tabla == "study_progress":
            return c("enrollment_id").in_(self._ids("study_enrollments"))
        if tabla in ("risk_threats", "risk_vulnerabilities"):
            return c("risk_id").in_(self._ids("risks"))
        # Solo para quien lo ve todo, y también cualquier tabla nueva sin regla.
        return c("id").is_(None)

    def _servicios(self) -> Select:
        return select(_T["services"].c.id).where(_T["services"].c.line_id.in_(self.lineas))


def limite(db: Session) -> Limite | None:
    return db.info.get("limite_lineas")


def gestiona(db: Session, proyecto: Project) -> bool:
    """Quien lleva su línea. El asignado de otra línea lo ve y lo edita, pero no gestiona su equipo ni lo borra."""
    lim = limite(db)
    return lim is None or proyecto.line_id in lim.lineas


def solo_personas(db: Session, stmt: Select, columna) -> Select:
    """Deja en la consulta solo a las personas que ve quien llama."""
    lim = limite(db)
    return stmt if lim is None else stmt.where(columna.in_(lim.personas()))


def familias_de(db: Session, user) -> frozenset[str]:
    """Familias (sec, dev) en las que trabaja. Un admin con todas las líneas, o quien no es admin, en las dos."""
    ambas = frozenset({"sec", "dev"})
    if user.role != RoleCode.ADMIN.value:
        return ambas
    activas = dict(db.execute(select(BusinessLine.id, BusinessLine.family).where(
        BusinessLine.organization_id == user.organization_id, BusinessLine.is_active.is_(True))).all())
    suyas = set(db.scalars(select(UserLine.line_id).where(UserLine.user_id == user.id))) & set(activas)
    if suyas == set(activas):
        return ambas
    # Una línea sin familia sirve a las dos.
    return frozenset(f for x in suyas for f in ((activas[x],) if activas[x] else ambas))


def limite_de(db: Session, user) -> Limite | None:
    """El de una persona; None si lo ve todo o no es admin. `user`: id, organization_id y role."""
    if user.role != RoleCode.ADMIN.value:
        return None
    activas = dict(db.execute(select(BusinessLine.id, BusinessLine.family).where(
        BusinessLine.organization_id == user.organization_id, BusinessLine.is_active.is_(True))).all())
    suyas = set(db.scalars(select(UserLine.line_id).where(UserLine.user_id == user.id))) & set(activas)
    if suyas == set(activas):
        return None
    # Una línea sin familia sirve a las dos.
    sec = any(activas[x] != "dev" for x in suyas)
    return Limite(user.id, frozenset(suyas), sec)


def aplicar(db: Session, user) -> None:
    """Fija el límite de la petición."""
    db.info.pop("limite_lineas", None)
    db.info.pop("project_scope", None)
    if (lim := limite_de(db, user)) is not None:
        db.info["limite_lineas"] = lim
    if user.role == RoleCode.ADMIN.value:
        db.info["project_scope"] = project_scope(user.id, user.organization_id, POR_PADRE)


@event.listens_for(Session, "do_orm_execute")
def _filtrar(estado) -> None:
    if not estado.is_column_load and (estado.is_select or estado.is_update or estado.is_delete):
        if restrictions := estado.session.info.get("project_scope"):
            estado.statement = estado.statement.options(*restrictions)
    lim = limite(estado.session)
    if lim is None or estado.is_column_load or estado.execution_options.get("todas_las_lineas"):
        return
    if estado.is_select or estado.is_update or estado.is_delete:
        estado.statement = estado.statement.options(*lim.opciones)


def _linea_para(db: Session, obj, lim: Limite | None) -> int | None:
    """La de su servicio; si no, la única del cliente; si no, la primera de quien lo crea."""
    permitida = (lambda x: x is not None and (lim is None or x in lim.lineas))
    service_id = getattr(obj, "service_id", None)
    if service_id:
        linea = db.scalar(select(Service.line_id).where(Service.id == service_id))
        if permitida(linea):
            return linea
    client_id = getattr(obj, "client_id", None)
    if client_id:
        del_cliente = [x for x in db.scalars(select(ClientLine.line_id).where(ClientLine.client_id == client_id))
                       if permitida(x)]
        if len(del_cliente) == 1:
            return del_cliente[0]
    return min(lim.lineas) if lim and lim.lineas else None


@event.listens_for(Session, "before_flush")
def _poner_linea(db: Session, _contexto, _instancias) -> None:
    lim = limite(db)
    with db.no_autoflush:
        for obj in list(db.new):
            if lim and not lim.lineas and isinstance(obj, (Client, Project, ProjectIdea, Lead, WorkRequest, SupportTicket)):
                raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes ninguna línea asignada.")
            if isinstance(obj, (Project, ProjectIdea, Lead, WorkRequest, SupportTicket)) and obj.line_id is None:
                obj.line_id = _linea_para(db, obj, lim)
        if lim:
            db.info["clientes_nuevos"] = [o for o in db.new if isinstance(o, Client)]


@event.listens_for(Session, "after_flush")
def _linea_de_cliente_nuevo(db: Session, _contexto) -> None:
    """El cliente que crea un admin limitado es de sus líneas: si no, dejaría de verlo."""
    for cliente in db.info.pop("clientes_nuevos", []):
        db.execute(insert(ClientLine.__table__), [
            {"client_id": cliente.id, "line_id": x} for x in sorted(limite(db).lineas)])
