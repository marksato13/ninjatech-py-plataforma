"""Módulos que el super_admin puede apagar a una persona.

Cada primer tramo de ruta (`/api/v1/<tramo>`) está en un módulo o en LIBRES: lo exige
`tests/test_modulos_por_persona.py`. Lo que no se apaga queda como diga el rol.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.core.navegacion import opcion


@dataclass(frozen=True)
class Modulo:
    code: str
    label: str
    menus: tuple[str, ...]
    tramos: tuple[str, ...]
    # Solo para quien tiene una línea de esa familia. None: de las dos.
    familia: str | None = None

    @property
    def roles(self) -> tuple[str, ...]:
        """Roles asignables que pueden usar alguna de sus pantallas."""
        permitidos = {r for m in self.menus for r in opcion("staff", m).permitidas}
        return tuple(r for r in ("admin", "collaborator") if r in permitidos)


def _m(code: str, label: str, menus: str, tramos: str, familia: str | None = None) -> Modulo:
    return Modulo(code, label, tuple(f"/dashboard/{x}" for x in menus.split()), tuple(tramos.split()), familia)


MODULOS: tuple[Modulo, ...] = (
    _m("clients", "Clientes", "clients", "clients client-sites client-contacts client-services"),
    _m("leads", "Posibles clientes", "leads", "leads"),
    _m("solutions", "Soluciones", "soluciones", "solutions"),
    _m("ideas", "Ideas de proyecto", "ideas", "project-ideas"),
    _m("services", "Servicios", "services", "services"),
    _m("quotes", "Solicitudes y cotizaciones", "work-requests", "work-requests quotes"),
    _m("projects", "Proyectos", "projects cobros",
       "projects project-teams project-members project-requirements project-recommendations project-docs tracking alliances requirements "
       "acceptance-cases payment-milestones workflow-templates"),
    _m("tasks", "Mis tareas", "mis-tareas", "project-tasks time-entries"),
    _m("work-orders", "Órdenes de trabajo", "work-orders mis-ordenes", "work-orders"),
    _m("tickets", "Tickets", "support-tickets", "support-tickets"),
    _m("work-windows", "Ventanas de trabajo", "work-windows", "work-windows"),
    _m("reviews", "Revisiones", "security-reviews", "security-reviews", "sec"),
    _m("devices", "Dispositivos", "devices", "devices device-configs device-connections", "sec"),
    _m("integrations", "Integraciones", "integrations", "integrations collection security-events", "sec"),
    _m("risks", "Riesgos", "risks", "risks risk-scoring", "sec"),
    _m("hardening", "Hardening", "hardening", "hardening", "sec"),
    _m("vulnerabilities", "Vulnerabilidades", "vulnerabilities", "vulnerability-inventory", "sec"),
    _m("sgsi", "Gestión SGSI", "sgsi audits compliance architecture", "compliance audits architecture", "sec"),
    _m("netdoctor", "NetDoctor", "netdoctor", "netdoctor", "sec"),
    _m("catalog-devices", "Catálogo de equipos", "catalog-devices", "catalog", "sec"),
    _m("soc-report", "Informe SOC", "soc-report", "health-score", "sec"),
    _m("systems", "Sistemas", "sistemas", "client-systems", "dev"),
    _m("deployments", "Despliegues", "despliegues", "deployments", "dev"),
    _m("office", "Oficina", "oficina", "office"),
    _m("collaborators", "Colaboradores", "collaborators", "collaborators"),
    _m("training", "Formación", "formacion", "study growth skills user-certifications"),
    _m("users", "Usuarios", "users", "users"),
    _m("applications", "Postulaciones", "applications", "job-applications"),
    _m("reports", "Reportes", "reports", "reports dashboard"),
)

# Sesión, menús y catálogos que usan todas las pantallas. Las alertas se filtran por dentro.
# Auditoría y accesos son del super_admin, a quien no se le apaga nada.
LIBRES = frozenset({
    "auth", "navigation", "module-access", "business-lines", "organizations", "areas", "project-types", "products",
    "dashboard-goals", "doc-types", "alerts", "audit-logs", "capsulas", "",
    # D-41: el buscador no es un módulo; comprueba el de cada tipo antes de juntar resultados.
    "search",
    # D-45: avisos del portal. Solo para el cliente, y cada fuente aplica su propio alcance.
    "client-notices",
})

# Con el módulo apagado, su listado sigue sirviendo para elegir por el nombre.
SOLO_NOMBRE = frozenset({"clients", "projects", "users", "services"})

POR_CODIGO = {m.code: m for m in MODULOS}
POR_TRAMO = {t: m.code for m in MODULOS for t in m.tramos}
# Módulo al que pertenece cada tipo de alerta.
POR_ALERTA = {
    "user_certification": "training",
    "user_skill": "training",
    "quote": "quotes", "work_order": "work-orders",
    "integration": "integrations", "review_finding": "reviews", "device": "devices", "support_ticket": "tickets",
    "risk": "risks",
}

# Pantallas de una familia que no son de ningún módulo.
MENUS_DE_FAMILIA = {"sec": (), "dev": ("/dashboard/panel-dev", "/dashboard/ninja-dev")}
FAMILIAS = frozenset(MENUS_DE_FAMILIA)

_BASE = "/api/v1/"


def modulo_de(metodo: str, ruta: str) -> str | None:
    """Módulo que hace falta para esta petición. None: no depende de ninguno."""
    if not ruta.startswith(_BASE):
        return None
    tramo, _, resto = ruta[len(_BASE):].partition("/")
    if metodo == "GET" and not resto and tramo in SOLO_NOMBRE:
        return None
    return POR_TRAMO.get(tramo)
