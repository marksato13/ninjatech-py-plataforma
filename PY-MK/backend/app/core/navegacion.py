"""Menus de la aplicacion: que opciones existen y a quien se pueden mostrar.

Hay tres superficies, y cada una tiene sus propias audiencias:

    public   la barra del sitio web.      Audiencia: visitor
    staff    el menu lateral del panel.   super_admin, admin, collaborator
    portal   el menu lateral del portal.  client, collaborator, admin, super_admin

Cada opcion se identifica por su RUTA (`clave`), que es lo que el frontend ya
tiene, asi que no hace falta mantener ids aparte.

## Lo que esto controla y lo que NO

Controla **que se muestra**. No es un permiso. Quien conozca la direccion de
una pagina la abre igual si el backend no se lo impide; lo que lo impide es
`require_roles` en cada endpoint.

Por eso cada opcion declara `permitidas`: los roles a los que el backend ya
deja usar esa pantalla. El editor solo puede **mostrar u ocultar dentro de
ese conjunto**. Mostrarle "Leads" a un colaborador no serviria de nada: veria
el enlace y recibiria un 403 al pulsarlo. Un menu que lleva a errores es peor
que uno que no muestra la opcion.

Las listas por defecto replican lo que el frontend tenia escrito en el codigo
(`sidebar.tsx`, `portal-sidebar.tsx`, `site-header.tsx`), de modo que sin
ningun cambio guardado nadie nota nada.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

MenuLine = Literal["comun", "sec", "dev"]

# Superficie -> audiencias que tiene.
SUPERFICIES: dict[str, tuple[str, ...]] = {
    "public": ("visitor",),
    "staff": ("super_admin", "admin", "collaborator"),
    # El aliado solo accede a proyectos por contrato.
    "portal": ("client", "partner"),
}

_STAFF = ("super_admin", "admin", "collaborator")
_ADMINS = ("super_admin", "admin")


@dataclass(frozen=True)
class Opcion:
    superficie: str
    clave: str  # la ruta
    etiqueta: str
    grupo: str
    # Roles que el backend deja usar esa pantalla. Por defecto se muestra a
    # todos ellos.
    permitidas: tuple[str, ...]
    # Audiencias a las que NO se puede ocultar: ocultarlas dejaria a alguien
    # sin forma de entrar o de volver a arreglarlo.
    obligatoria_para: tuple[str, ...] = ()
    # Capsula de funcionalidad de la que depende. Si esta apagada, la opcion
    # no se muestra a nadie, diga lo que diga esta configuracion.
    capsula: str | None = None
    linea: MenuLine = "comun"
    # Nace fuera del menú: no es de gestión diaria. El super admin puede mostrarla
    # desde Menús por rol, y sus datos y su API siguen intactos.
    oculta: bool = False


def _pub(clave: str, etiqueta: str, *, fija: bool = False) -> Opcion:
    return Opcion(
        "public", clave, etiqueta, "Sitio web", ("visitor",),
        obligatoria_para=("visitor",) if fija else (),
    )


def _staff(clave, etiqueta, grupo, permitidas=_STAFF, *, fija=(), capsula=None, linea: MenuLine = "comun",
           oculta: bool = False) -> Opcion:
    return Opcion("staff", clave, etiqueta, grupo, permitidas, tuple(fija), capsula, linea, oculta)


def _portal(clave, etiqueta, permitidas) -> Opcion:
    return Opcion("portal", clave, etiqueta, "Portal", tuple(permitidas))


OPCIONES: tuple[Opcion, ...] = (
    # --- Sitio web ----------------------------------------------------------
    _pub("/", "Inicio"),
    _pub("/nosotros", "Nosotros"),
    _pub("/servicios", "Servicios"),
    _pub("/proyectos", "Proyectos"),
    _pub("/contacto", "Contacto"),
    # Con la capsula apagada no sale en el menu y la pagina responde 404.
    Opcion("public", "/colabora", "Colabora", "Sitio web", ("visitor",), capsula="colabora"),
    # Sin Login nadie podria entrar al panel para deshacer el cambio.
    _pub("/login", "Login", fija=True),
    # --- Panel del equipo ---------------------------------------------------
    _staff("/dashboard", "Resumen", "Inicio"),
    _staff("/dashboard/mis-tareas", "Mis tareas", "Inicio"),
    _staff("/dashboard/mis-ordenes", "Mis órdenes", "Inicio", ("collaborator",)),
    _staff("/dashboard/leads", "Posibles clientes", "Comercial", _ADMINS),
    _staff("/dashboard/clients", "Clientes", "Comercial"),
    _staff("/dashboard/soluciones", "Soluciones", "Comercial", _ADMINS),
    _staff("/dashboard/services", "Servicios", "Comercial", _ADMINS),
    _staff("/dashboard/contenidos", "Contenidos", "Comercial", _ADMINS),
    _staff("/dashboard/work-requests", "Solicitudes y cotizaciones", "Comercial", _ADMINS),
    _staff("/dashboard/cobros", "Cobros", "Comercial", _ADMINS),
    _staff("/dashboard/ideas", "Ideas de proyecto", "Proyectos y trabajo", _ADMINS),
    _staff("/dashboard/projects", "Proyectos", "Proyectos y trabajo"),
    _staff("/dashboard/work-orders", "Órdenes de trabajo", "Proyectos y trabajo", _ADMINS),
    _staff("/dashboard/work-windows", "Agenda de trabajo", "Proyectos y trabajo"),
    _staff("/dashboard/support-tickets", "Tickets", "Proyectos y trabajo"),
    _staff("/dashboard/panel-dev", "Panel Ninja Dev", "Ninja Dev", linea="dev"),
    _staff("/dashboard/sistemas", "Sistemas", "Ninja Dev", linea="dev"),
    _staff("/dashboard/despliegues", "Despliegues", "Ninja Dev", linea="dev"),
    _staff("/dashboard/ninja-dev", "Guía Ninja Dev", "Ninja Dev", linea="dev"),
    _staff("/dashboard/security-reviews", "Revisiones", "Ninja Sec", linea="sec"),
    _staff("/dashboard/audits", "Encargos de auditoría", "Ninja Sec", linea="sec"),
    _staff("/dashboard/risks", "Riesgos", "Ninja Sec", linea="sec"),
    _staff("/dashboard/vulnerabilities", "Vulnerabilidades", "Ninja Sec", linea="sec", oculta=True),
    _staff("/dashboard/devices", "Dispositivos", "Ninja Sec", linea="sec"),
    _staff("/dashboard/catalog-devices", "Catálogo de equipos", "Ninja Sec", linea="sec", oculta=True),
    _staff("/dashboard/netdoctor", "NetDoctor", "Ninja Sec", linea="sec", oculta=True),
    _staff("/dashboard/architecture", "Arquitectura empresarial", "Ninja Sec", linea="sec", oculta=True),
    _staff("/dashboard/sgsi", "Guía SGSI", "Ninja Sec", linea="sec"),
    _staff("/dashboard/compliance", "Controles SGSI", "Ninja Sec", linea="sec"),
    _staff("/dashboard/integrations", "Integraciones", "Ninja Sec", linea="sec", capsula="telemetria", oculta=True),
    _staff("/dashboard/hardening", "Hardening", "Ninja Sec", linea="sec", capsula="telemetria", oculta=True),
    _staff("/dashboard/soc-report", "Informe SOC", "Ninja Sec", linea="sec", capsula="telemetria", oculta=True),
    _staff("/dashboard/oficina", "Oficina", "Personas"),
    _staff("/dashboard/collaborators", "Carnalitos", "Personas"),
    _staff("/dashboard/formacion", "Formación", "Personas"),
    _staff("/dashboard/users", "Usuarios", "Personas", _ADMINS),
    _staff("/dashboard/applications", "Postulaciones", "Personas", _ADMINS),
    _staff("/dashboard/reports", "Reportes", "Control", _ADMINS),
    _staff("/dashboard/audit", "Registro de auditoría", "Control", ("super_admin",)),
    # El super admin siempre puede recuperar el acceso al editor de menús.
    _staff("/dashboard/settings", "Configuración", "Control", _ADMINS,
           fija=("super_admin",)),
    # --- Portal -------------------------------------------------------------
    _portal("/portal", "Inicio", ("client",)),
    _portal("/portal/projects", "Proyectos", ("client", "partner")),
    _portal("/portal/sistemas", "Mis sistemas", ("client",)),
    _portal("/portal/inventory", "Inventario", ("client",)),
    _portal("/portal/documents", "Documentos", ("client",)),
    _portal("/portal/tickets", "Tickets", ("client",)),
    _portal("/portal/work-orders", "Trabajos y cotizaciones", ("client",)),
    _portal("/portal/work-windows", "Ventanas de trabajo", ("client",)),
    _portal("/portal/services", "Servicios", ("client",)),
    _portal("/portal/profile", "Perfil", ("client",)),
)

_POR_CLAVE: dict[tuple[str, str], Opcion] = {(o.superficie, o.clave): o for o in OPCIONES}


def opcion(superficie: str, clave: str) -> Opcion | None:
    return _POR_CLAVE.get((superficie, clave))


def opciones_de(superficie: str) -> list[Opcion]:
    return [o for o in OPCIONES if o.superficie == superficie]


def visible_por_defecto(o: Opcion, audiencia: str) -> bool:
    return audiencia in o.permitidas and not o.oculta


def audiencias_de(o: Opcion) -> tuple[str, ...]:
    """Audiencias de la superficie a las que esta opcion se puede mostrar."""
    return tuple(a for a in SUPERFICIES[o.superficie] if a in o.permitidas)
