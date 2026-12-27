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

/** En qué punto del recorrido está un cambio. */
export function faseCambio(t: SupportTicketItem): { texto: string; clase: string } {
  if (t.converted_project_id) return { texto: "Convertido en tarea", clase: "badge-approved" };
  if (t.client_decision === "approved") return { texto: "Aprobado por el cliente", clase: "badge-approved" };
  if (t.client_decision === "rejected") return { texto: "Rechazado por el cliente", clase: "badge-rejected" };
  if (t.estimate_hours != null) return { texto: "Esperando al cliente", clase: "badge-pending" };
  return { texto: "Por estimar", clase: "badge-draft" };
}

// Límites del servidor (TicketEstimate y TicketConvert en support_ticket.py).
export const HORAS_MAX = 9999;
export const NOTA_MAX = 1000;
export const NOMBRE_PROYECTO_MIN = 3;
export const NOMBRE_PROYECTO_MAX = 160;

export const horasValidas = (horas: string) => horas.trim() !== "" && Number(horas) > 0 && Number(horas) <= HORAS_MAX;
