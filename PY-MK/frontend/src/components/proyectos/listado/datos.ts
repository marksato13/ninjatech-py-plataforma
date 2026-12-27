import type { AreaItem, DashboardClient, ProductItem, ProjectItem, ProjectMemberItem, ProjectTypeItem, ServiceItem } from "@/lib/api";
import { isOpenProject } from "@/lib/dashboard-filters";

export const PROJECT_FILTERS = ["ongoing", "planning", "active", "paused", "completed"];

export const KANBAN_COLUMNS = [
  { key: "planning", label: "Planificación" },
  { key: "active", label: "Activos" },
  { key: "paused", label: "En pausa" },
  { key: "completed", label: "Completados" },
] as const;

export type DatosListado = {
  projects: ProjectItem[];
  clients: DashboardClient[];
  areas: AreaItem[];
  types: ProjectTypeItem[];
  services: ServiceItem[];
  products: ProductItem[];
};

/** Filtros que viven en la dirección, además de `status` y `line`. */
export type FiltrosListado = { tipo: string; cliente: string; area: string };
export type ClaveFiltro = keyof FiltrosListado | "vista";
export type Vista = "list" | "kanban";

export function leerFiltros(params: URLSearchParams): FiltrosListado & { vista: Vista } {
  return {
    tipo: params.get("tipo") || "all",
    cliente: params.get("cliente") || "all",
    area: params.get("area") || "all",
    vista: params.get("vista") === "kanban" ? "kanban" : "list",
  };
}

/** La misma dirección con un filtro cambiado. «Todos» y la vista de lista no se escriben. */
export function urlConFiltro(path: string, search: string, clave: ClaveFiltro, valor: string) {
  const params = new URLSearchParams(search);
  if (valor && valor !== "all" && !(clave === "vista" && valor === "list")) params.set(clave, valor);
  else params.delete(clave);
  return params.size ? `${path}?${params}` : path;
}

export function filtrarProyectos(items: ProjectItem[], estado: string, filtros: FiltrosListado) {
  return items.filter((item) => {
    const statusMatch = estado === "ongoing" ? isOpenProject(item) : estado === "all" || item.status === estado;
    const typeMatch = filtros.tipo === "all" || String(item.project_type_id || "") === filtros.tipo;
    const clientMatch = filtros.cliente === "all" || String(item.client_id || "") === filtros.cliente;
    const areaMatch = filtros.area === "all" || String(item.area_id || "") === filtros.area;
    return statusMatch && typeMatch && clientMatch && areaMatch;
  });
}

export function agruparPorProyecto(miembros: ProjectMemberItem[]) {
  const porProyecto = new Map<number, ProjectMemberItem[]>();
  for (const miembro of miembros) porProyecto.set(miembro.project_id, [...(porProyecto.get(miembro.project_id) ?? []), miembro]);
  return porProyecto;
}
