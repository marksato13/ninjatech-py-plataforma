import { ApiError } from "@/lib/session-expired";

export const SERVICIO_VACIO = { title: "", areaId: "", category: "", summary: "", description: "", price_label: "", is_public: true, active: true };
export type NuevoServicioForm = typeof SERVICIO_VACIO;

export const ESTADOS = [
  { id: "all", label: "Todas" },
  { id: "NEW", label: "Nuevas" },
  { id: "REVIEW", label: "En revisión" },
  { id: "CLOSED", label: "Cerradas" },
];

export const slugDe = (titulo: string) => titulo.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** El motivo del servidor cuando ayuda a corregir; si no, `otro`. */
export function motivo(err: unknown, otro: string) {
  return err instanceof ApiError && [403, 404, 409, 422].includes(err.status) ? err.message : otro;
}

/** Un corte al actualizar conserva lo cargado. Perder el acceso lo retira. */
export function perdida(q: { isError: boolean; data?: unknown; error?: unknown }) {
  return q.isError && (!q.data || (q.error instanceof ApiError && [401, 403, 404].includes(q.error.status)));
}
