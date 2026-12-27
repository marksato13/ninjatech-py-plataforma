import type { SupportTicketItem } from "@/lib/api";

/**
 * 35-P-03: solicitudes de cambio.
 *
 * Una incidencia es algo que falla; un cambio es algo nuevo sobre un sistema
 * que el cliente ya tiene. El cambio sigue este recorrido:
 *   el cliente lo pide → el equipo lo estima → el cliente aprueba o rechaza
 *   → (si aprueba) un admin lo convierte en tarea de un proyecto.
 * Rechazar exige un motivo; reestimar tras un rechazo reabre la decisión.
 */

export const fmtHoras = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(1)} h`;

export const HORAS_MIN = 0.5;
export const HORAS_MAX = 9999;

/** Las horas escritas, si son una estimación que se puede enviar; si no, null. */
export function horasValidas(texto: string): number | null {
  if (!texto.trim()) return null;
  const n = Number(texto);
  return Number.isFinite(n) && n >= HORAS_MIN && n <= HORAS_MAX ? n : null;
}

/** En qué punto del recorrido está un cambio. */
export function faseCambio(t: SupportTicketItem): { texto: string; clase: string } {
  if (t.converted_project_id) return { texto: "Convertido en tarea", clase: "badge-approved" };
  if (t.client_decision === "approved") return { texto: "Aprobado por el cliente", clase: "badge-approved" };
  if (t.client_decision === "rejected") return { texto: "Rechazado por el cliente", clase: "badge-rejected" };
  if (t.estimate_hours != null) return { texto: "Esperando al cliente", clase: "badge-pending" };
  return { texto: "Por estimar", clase: "badge-draft" };
}

/** Qué puede hacer el equipo con el cambio. Las mismas reglas que aplica el servidor. */
export function accionesEquipo(t: SupportTicketItem, esAdmin: boolean) {
  const aprobado = t.client_decision === "approved";
  const convertido = !!t.converted_project_id;
  return {
    aprobado,
    convertido,
    puedeEstimar: !aprobado && !convertido,
    puedeConvertir: esAdmin && aprobado && !convertido,
  };
}

/** El cliente solo decide sobre una estimación que todavía espera su respuesta. */
export const esperaDecision = (t: SupportTicketItem) => t.estimate_hours != null && !t.client_decision;
