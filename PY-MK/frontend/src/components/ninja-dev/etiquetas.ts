import type { EstadoSistema, FlujoRamas, Metodologia, PlanSoporte, ResultadoDespliegue, TipoEntorno } from "@/lib/api";

/** Etiquetas compartidas por las pantallas de Ninja Dev (plan 35). */

export const ESTADO_SISTEMA: Record<EstadoSistema, { label: string; cls: string }> = {
  en_construccion:  { label: "En construcción",  cls: "badge-info" },
  en_produccion:    { label: "En producción",    cls: "badge-active" },
  en_mantenimiento: { label: "En mantenimiento", cls: "badge-pending" },
  retirado:         { label: "Retirado",         cls: "badge-archived" },
};

/** Sin precios: los planes se cotizan fuera del repositorio. */
export const PLAN_SOPORTE: Record<PlanSoporte, string> = {
  ninguno: "Sin plan",
  basico: "Básico",
  profesional: "Profesional",
  a_medida: "A medida",
};

export const METODOLOGIA: Record<Metodologia, string> = {
  kanban: "Kanban",
  scrum: "Scrum",
  por_fases: "Por fases",
};

export const FLUJO_RAMAS: Record<FlujoRamas, string> = {
  gitflow: "GitFlow (main, develop y ramas)",
  trunk: "Rama única con PR cortos",
};

/** Punto de partida por tipo de proyecto. El porqué está en la Guía Ninja Dev. */
export const STACK_SUGERIDO: { tipo: string; stack: string }[] = [
  { tipo: "Sistema a medida", stack: "Next.js + TypeScript + FastAPI + PostgreSQL + Docker Compose" },
  { tipo: "Web corporativa", stack: "Astro o Next.js estático + CDN" },
  { tipo: "API e integraciones", stack: "FastAPI + PostgreSQL + OpenAPI" },
  { tipo: "Automatización", stack: "Python + programador de tareas" },
  { tipo: "App móvil", stack: "PWA primero; React Native con Expo si hace falta instalarla" },
];

export const ENTORNO: Record<TipoEntorno, { label: string; cls: string }> = {
  dev:     { label: "Desarrollo", cls: "badge-draft" },
  staging: { label: "Pruebas",    cls: "badge-info" },
  prod:    { label: "Producción", cls: "badge-active" },
};

export const RESULTADO: Record<ResultadoDespliegue, { label: string; cls: string }> = {
  ok:        { label: "Salió bien", cls: "badge-active" },
  fallido:   { label: "Falló",      cls: "badge-rejected" },
  revertido: { label: "Revertido",  cls: "badge-expired" },
};

/**
 * Fecha corta. Un instante (`DateTime`, UTC sin zona) se muestra en hora de Lima, aunque el
 * equipo use otra zona. Un día sin hora (`Date`, AAAA-MM-DD) es ese día en todas partes.
 */
export function fechaCorta(iso?: string | null): string {
  if (!iso) return "—";
  if (SOLO_DIA.test(iso)) return new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-PE", { dateStyle: "medium", timeZone: "UTC" });
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" });
}

const SOLO_DIA = /^\d{4}-\d{2}-\d{2}$/;
const DIA_MS = 86_400_000;

/** Días que faltan para una fecha (negativo si ya pasó), contando desde hoy en Lima. */
export function diasHasta(iso?: string | null): number | null {
  if (!iso) return null;
  const dia = SOLO_DIA.test(iso) ? iso : new Date(Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`) - 5 * 3600_000).toISOString().slice(0, 10);
  const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  return Math.round((Date.parse(`${dia}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / DIA_MS);
}

export function textoVence(iso?: string | null): string {
  const d = diasHasta(iso);
  if (d === null) return "—";
  if (d < 0) return `venció hace ${-d} d`;
  if (d === 0) return "vence hoy";
  return `vence en ${d} d`;
}

/** Mensaje del error tal como lo manda la API (viene en español). */
export function mensajeError(err: unknown): string | undefined {
  return err instanceof Error ? err.message : undefined;
}
