import type { ProjectTaskItem } from "@/lib/api";

export type EstadoTarea = "pending" | "in_progress" | "done";

export const SIN_HITO = "Sin hito asignado";

export const ETIQUETA_ESTADO: Record<EstadoTarea, string> = {
  pending:     "Pendiente",
  in_progress: "En curso",
  done:        "Hecha",
};

/**
 * Proyectos de las tareas visibles, por nombre. Salen de la lista sin filtrar:
 * si salieran de la ya filtrada, elegir un proyecto dejaría una sola opción en
 * el desplegable y no habría forma de volver a otro.
 */
export function proyectosDeTareas(tareas: ProjectTaskItem[]): Map<number, string> {
  const nombres = new Map<number, string>();
  for (const t of tareas) {
    if (t.project_name) nombres.set(t.project_id, t.project_name);
  }
  return new Map([...nombres].sort(([a, izq], [b, der]) => izq.localeCompare(der, "es") || a - b));
}

export function contarPorEstado(tareas: ProjectTaskItem[]) {
  return {
    pending: tareas.filter((t) => t.status === "pending").length,
    in_progress: tareas.filter((t) => t.status === "in_progress").length,
    done: tareas.filter((t) => t.status === "done").length,
  };
}
