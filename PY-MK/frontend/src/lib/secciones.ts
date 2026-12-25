import type { MisMenus } from "@/lib/api/navigation";
import { type Linea, type Modo, visibleMenuPath } from "@/lib/modo";

/**
 * Pantallas que comparten una sola opción del menú y se recorren con pestañas.
 *
 * Cada pantalla conserva su dirección, su permiso y su casilla en «Menús por rol»:
 * aquí solo se decide cómo se agrupan a la vista. La opción abre la primera
 * pantalla visible, así que el orden importa.
 */
export type Pantalla = {
  href: string;
  label: string;
  /** Sin audiencia la ve todo el equipo. */
  audiencia?: "admin" | "super_admin";
  /** Solo para respuestas anteriores, que no clasifican cada ruta. */
  linea?: Linea;
};
export type Seccion = { label: string; pantallas: readonly Pantalla[] };

export const SECCIONES: readonly Seccion[] = [
  { label: "Catálogo", pantallas: [
    { href: "/dashboard/services", label: "Servicios", audiencia: "admin" },
    { href: "/dashboard/soluciones", label: "Soluciones", audiencia: "admin" },
    { href: "/dashboard/contenidos", label: "Contenidos", audiencia: "admin" },
  ] },
  { label: "Proyectos", pantallas: [
    { href: "/dashboard/projects", label: "Proyectos" },
    { href: "/dashboard/ideas", label: "Ideas de proyecto", audiencia: "admin" },
  ] },
  { label: "Sistemas", pantallas: [
    { href: "/dashboard/sistemas", label: "Sistemas", linea: "dev" },
    { href: "/dashboard/despliegues", label: "Despliegues", linea: "dev" },
    { href: "/dashboard/panel-dev", label: "Panel Ninja Dev", linea: "dev" },
  ] },
  { label: "Auditorías", pantallas: [
    { href: "/dashboard/audits", label: "Encargos de auditoría", linea: "sec" },
    { href: "/dashboard/security-reviews", label: "Revisiones", linea: "sec" },
  ] },
  { label: "SGSI", pantallas: [
    { href: "/dashboard/risks", label: "Riesgos", linea: "sec" },
    { href: "/dashboard/compliance", label: "Controles SGSI", linea: "sec" },
  ] },
  { label: "Equipo", pantallas: [
    { href: "/dashboard/collaborators", label: "Carnalitos" },
    { href: "/dashboard/users", label: "Usuarios", audiencia: "admin" },
    { href: "/dashboard/oficina", label: "Oficina" },
  ] },
  { label: "Formación", pantallas: [
    { href: "/dashboard/formacion", label: "Formación" },
    { href: "/dashboard/ninja-dev", label: "Guía Ninja Dev", linea: "dev" },
    { href: "/dashboard/sgsi", label: "Guía SGSI", linea: "sec" },
  ] },
  { label: "Configuración", pantallas: [
    { href: "/dashboard/settings", label: "Configuración", audiencia: "admin" },
    { href: "/dashboard/audit", label: "Registro de auditoría", audiencia: "super_admin" },
  ] },
];

export function seccionDe(href: string): Seccion | undefined {
  return SECCIONES.find((s) => s.pantallas.some((p) => p.href === href));
}

/** Lo que este perfil puede abrir dentro de una opción del menú. */
export function pantallasVisibles(
  seccion: Seccion, nav: MisMenus, modo: Modo, disponible: (href: string) => boolean,
): readonly Pantalla[] {
  const { role, staff, blocked } = nav;
  if (!Array.isArray(staff) || !Array.isArray(blocked)) return [];
  return seccion.pantallas.filter(({ href, audiencia, linea }) => staff.includes(href) && !blocked.includes(href)
    && (!audiencia || role === "super_admin" || role === audiencia)
    && disponible(href) && visibleMenuPath(nav, href, modo, linea));
}

/** Pestañas de la pantalla abierta. Con una sola visible no hay nada que elegir. */
export function pestanasDe(
  pathname: string, nav: MisMenus, modo: Modo, disponible: (href: string) => boolean,
): Seccion | null {
  const seccion = seccionDe(pathname);
  if (!seccion) return null;
  const pantallas = pantallasVisibles(seccion, nav, modo, disponible);
  return pantallas.length > 1 && pantallas.some((p) => p.href === pathname) ? { ...seccion, pantallas } : null;
}
