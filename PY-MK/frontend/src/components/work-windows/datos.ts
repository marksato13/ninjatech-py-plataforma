import type { WorkWindowImpact, WorkWindowStatus } from "@/lib/api";
import { limaAUtc } from "@/lib/hora-lima";

export const WW_STATUS: Record<WorkWindowStatus, { label: string; cls: string }> = {
  requested:   { label: "Esperando al cliente", cls: "badge-pending" },
  approved:    { label: "Aprobada",             cls: "badge-approved" },
  rejected:    { label: "Rechazada",            cls: "badge-rejected" },
  in_progress: { label: "En ejecución",         cls: "badge-info" },
  completed:   { label: "Completada",           cls: "badge-active" },
  rolled_back: { label: "Vuelta atrás",         cls: "badge-expired" },
  cancelled:   { label: "Cancelada",            cls: "badge-archived" },
};

export const WW_IMPACT: Record<WorkWindowImpact, { label: string; cls: string }> = {
  low:    { label: "Impacto bajo",  cls: "badge-active" },
  medium: { label: "Impacto medio", cls: "badge-pending" },
  high:   { label: "Impacto alto",  cls: "badge-rejected" },
};

export const ANTICIPACION_HORAS = 72;

/** El servidor guarda UTC sin zona. Se muestra siempre en hora de Lima, aunque el equipo use otra. */
export function fecha(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" });
}

/** Lo elegido en un campo, leído como hora de Lima, en UTC con zona para el servidor. */
export function limaAIso(valor: string): string | null {
  const utc = limaAUtc(valor);
  return utc ? `${utc}Z` : null;
}

/** Horas que faltan hasta una hora de Lima elegida en un campo. */
export function horasHasta(valor: string, ahora = Date.now()): number {
  const iso = limaAIso(valor);
  return iso ? (Date.parse(iso) - ahora) / 3_600_000 : Number.NaN;
}

export const FORM_VACIO = {
  project_id: "",
  title: "",
  change_description: "",
  systems_affected: "",
  impact: "medium" as WorkWindowImpact,
  rollback_plan: "",
  is_emergency: false,
  starts_at: "",
  ends_at: "",
};
export type FormVentana = typeof FORM_VACIO;

/** Qué falta o está mal en la petición, con su título y su explicación. `null` si está bien. */
export function problemaVentana(form: FormVentana, ahora = Date.now()): [string, string] | null {
  if (!form.project_id || !form.title || !form.change_description || !form.rollback_plan || !form.starts_at || !form.ends_at) {
    return ["Faltan datos", "Proyecto, título, cambio, plan de vuelta atrás, inicio y fin son obligatorios."];
  }
  const inicio = limaAIso(form.starts_at);
  const fin = limaAIso(form.ends_at);
  if (!inicio || !fin || Date.parse(fin) <= Date.parse(inicio)) return ["Fechas inválidas", "El fin tiene que ser posterior al inicio."];
  if (!form.is_emergency && horasHasta(form.starts_at, ahora) < ANTICIPACION_HORAS) {
    return ["Muy pronto", `Una ventana se pide con al menos ${ANTICIPACION_HORAS} h de anticipación.`];
  }
  return null;
}
