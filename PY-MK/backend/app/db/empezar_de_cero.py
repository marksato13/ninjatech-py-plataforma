"""Vacía los datos de trabajo y deja los catálogos y una sola cuenta super_admin.

Sin `--confirmar` es un ensayo en solo lectura: enseña qué se borra y da un código.
Con ese código se ejecuta. Si entre medias cambia algo, el código ya no vale.

    python -m app.db.empezar_de_cero --correo tu@correo.com
    python -m app.db.empezar_de_cero --correo tu@correo.com --confirmar CODIGO

No se puede deshacer salvo restaurando un respaldo (`PY-MK/infra/respaldos/README.md`).
Incluye la auditoría y los usuarios. No toca los archivos subidos al disco.
"""

from __future__ import annotations

import argparse
import hashlib

from sqlalchemy import delete, func, select, text, update
from sqlalchemy.orm import Session

import app.db.models  # noqa: F401  (registra todas las tablas)
from app.db.base import Base
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.user import User
from app.db.session import SessionLocal

# Catálogos y configuración. Todo lo demás se vacía.
SE_CONSERVAN = frozenset({
    "service_required_skills",  # El nivel requerido pertenece al catálogo.
    "organizations", "roles", "users", "business_lines", "areas", "project_types", "products", "services", "skills",
    "doc_types", "nav_visibility", "organization_alert_thresholds", "study_plans", "study_modules",
    "compliance_frameworks", "compliance_controls", "hardening_rules", "threats", "vulnerabilities", "netdoctor_issues",
    "catalog_devices", "catalog_device_links", "catalog_device_summaries", "cve_inventory_cache", "ip_reputation_cache",
    "workflow_template_versions", "workflow_template_steps", "line_module_policies",
    # Vaciarla devolvería la validez a las sesiones cerradas de la cuenta que se queda.
    "revoked_sessions",
})

# Se vacían. La prueba exige que toda tabla nueva entre en una de las dos listas.
SE_VACIAN = frozenset({
    "acceptance_case_requirements", "acceptance_cases", "application_assignments", "application_attachments", "application_events", "application_notes",
    "application_reviews", "architecture_elements", "architecture_models", "architecture_relationships", "audit_logs", "dashboard_goals",
    "audit_program_items", "audits", "client_contacts", "client_lines", "client_control_status", "client_profiles", "client_services", "client_sites",
    "maintenance_agreements", "client_system_deployments", "client_system_environments", "client_systems", "clients", "collaborator_profiles",
    "collection_snapshots", "device_configs", "device_connections", "devices", "integrations", "job_applications",
    # Se vacía, aunque sea configuración de la persona y no un dato de
    # trabajo: `office_presences.user_id` es NOT NULL porque una presencia sin
    # persona no existe, y conservarla exigiría hacerlo anulable, que sería
    # mentir sobre el modelo. Al vaciarla nadie desaparece de la planta: quien
    # no tiene fila se dibuja con los valores por defecto.
    "office_presences", "service_providers",
    "estimates", "estimate_items", "rate_cards", "estimate_hours", "estimate_batches",
    "leads", "level_changes", "password_links", "account_recovery", "payment_milestones", "project_devices", "project_docs", "project_doc_versions", "project_evidence", "project_ideas", "project_links", "project_members", "project_team_confirmations", "project_teams",
    "alliance_partners", "alliance_assignments", "alliance_deliveries", "alliance_settlements", "alliance_profit_agreements",
    "project_messages", "project_phases", "project_plan_steps", "project_plans", "project_recommendations", "project_repositories", "repository_access_requests", "project_requirements", "project_tasks", "project_updates", "projects", "quote_items",
    "quotes", "report_runs", "reports", "requirement_items", "requirement_versions", "review_attachments",
    "review_checklist_items", "review_findings", "review_recommendations", "risk_assets", "risk_controls", "risk_threats",
    "risk_vulnerabilities", "risks", "security_events", "security_reviews", "service_requests", "service_revisions", "solution_leads", "solution_projects",
    "solutions", "study_enrollments", "study_progress", "study_repo_access_requests", "support_ticket_events", "support_tickets", "task_reviews",
    "ticket_links", "user_certifications", "user_lines", "user_module_blocks", "user_capabilities", "user_skills", "work_events", "order_deliveries", "work_order_projects", "work_orders", "work_requests",
    "work_windows", "time_entries", "work_order_ratings", "client_notice_reads",
})

# Columnas con las que se reconoce una fila en el ensayo.
_NOMBRES = {
    "clients": "company_name", "projects": "name", "leads": "contact_name", "support_tickets": "title",
    "services": "title", "solutions": "name",
}


def inventario(db: Session, admin_id: int) -> list[str]:
    """Una línea por tabla con filas, los nombres principales y los usuarios que se van."""
    lineas = []
    for nombre in sorted(SE_VACIAN):
        t = Base.metadata.tables[nombre]
        n = db.scalar(select(func.count()).select_from(t)) or 0
        if n:
            lineas.append(f"{n:6}  {nombre}")
            if nombre in _NOMBRES:
                lineas += [f"          - {v}" for v in db.scalars(select(t.c[_NOMBRES[nombre]]).order_by(t.c.id))]
    for u in db.scalars(select(User).where(User.id != admin_id).order_by(User.id)):
        lineas.append(f"        usuario: {u.full_name} <{u.email}> {u.role_code.value}")
    return lineas


def codigo(lineas: list[str], db: Session, admin_id: int) -> str:
    """Cambia si cambia el inventario, la cuenta que queda o el último registro de auditoría."""
    log = Base.metadata.tables["audit_logs"]
    ultimo = db.scalar(select(func.max(log.c.id)))
    return hashlib.sha256("\n".join([*lineas, str(admin_id), str(ultimo)]).encode()).hexdigest()[:8]


def vaciar(db: Session, admin: User) -> None:
    """Todo en una transacción: si algo falla, no cambia nada. No hace commit."""
    tablas = Base.metadata.tables
    # Lo que se conserva puede apuntar a una cuenta que se va.
    for nombre in SE_CONSERVAN - {"users"}:
        for fk in tablas[nombre].foreign_keys:
            if fk.column.table.name == "users":
                col = fk.parent
                db.execute(update(tablas[nombre]).where(col != admin.id).values({col.name: None}))
    if db.get_bind().dialect.name == "postgresql":
        # Sin CASCADE: si falta una tabla en la lista, falla en vez de llevársela.
        db.execute(text("TRUNCATE TABLE " + ", ".join(sorted(SE_VACIAN)) + " RESTART IDENTITY"))
    else:
        for t in reversed(Base.metadata.sorted_tables):
            if t.name in SE_VACIAN:
                db.execute(delete(t))
    db.execute(delete(User).where(User.id != admin.id).execution_options(synchronize_session=False))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--correo", required=True, help="Cuenta super_admin que se queda")
    p.add_argument("--confirmar", help="Código que dio el ensayo")
    args = p.parse_args(argv)
    with SessionLocal() as db:
        if (db.scalar(select(func.count()).select_from(Base.metadata.tables["organizations"])) or 0) != 1:
            print("ABORTADO: solo funciona con una organización.")
            return 2
        admin = db.scalar(select(User).where(User.email == args.correo))
        if admin is None or admin.role_code != RoleCode.SUPER_ADMIN or not admin.is_active or admin.status != UserStatus.ACTIVE:
            print("ABORTADO: ese correo no es de un super_admin activo.")
            return 2
        if args.confirmar and db.get_bind().dialect.name == "postgresql":
            # Nadie escribe entre la comprobación del código y el borrado.
            db.execute(text("LOCK TABLE " + ", ".join(sorted(SE_VACIAN | {"users"})) + " IN ACCESS EXCLUSIVE MODE"))
        lineas = inventario(db, admin.id)
        c = codigo(lineas, db, admin.id)
        print("SE BORRA:")
        print("\n".join(lineas) or "  (nada)")
        print(f"\nSE QUEDA: {admin.full_name} <{admin.email}>, los catálogos y la configuración.")
        if not args.confirmar:
            print(f"\nEnsayo: no se tocó nada. Para ejecutarlo añade  --confirmar {c}")
            return 0
        if args.confirmar != c:
            print("\nABORTADO: el código no coincide; los datos cambiaron. Repite el ensayo.")
            return 3
        vaciar(db, admin)
        quedan = inventario(db, admin.id)
        if quedan:
            db.rollback()
            print("\nABORTADO: quedaban filas; no se cambió nada.")
            return 4
        db.commit()
        print("\nHecho.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
