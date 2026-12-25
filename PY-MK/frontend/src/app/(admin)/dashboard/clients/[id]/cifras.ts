import type { Cotizacion, HitoPagoCliente, ProjectItem, SupportTicketItem } from "@/lib/api";
import { getProjectStatusLabel } from "@/lib/labels";

import { quoteStatus } from "../../work-requests/queue";

/** Un cobro vencido manda sobre el próximo; sin fecha, no hay próximo que anunciar. */
export function resumenDePagos(hitos: readonly HitoPagoCliente[]) {
  const abiertos = hitos.filter((h) => h.status !== "paid");
  const proximo = abiertos.filter((h) => h.due_date && !h.overdue)
    .map((h) => h.due_date as string).sort()[0] ?? null;
  return { abiertos: abiertos.length, vencidos: abiertos.filter((h) => h.overdue).length, proximo };
}

/** Primero lo que falta cobrar, por vencimiento como llega del servidor; lo ya pagado, al final. */
export const pagadosAlFinal = (hitos: readonly HitoPagoCliente[]) =>
  [...hitos].sort((a, b) => Number(a.status === "paid") - Number(b.status === "paid"));

/** Las que el cliente todavía puede aprobar hoy, y la primera que vence. */
export function resumenDeCotizaciones(cotizaciones: readonly Cotizacion[], hoy: string) {
  const enEspera = cotizaciones.filter((q) => quoteStatus(q, hoy) === "sent");
  return {
    enEspera: enEspera.length,
    vence: enEspera.map((q) => q.valid_until).sort()[0] ?? null,
    borradores: cotizaciones.filter((q) => q.status === "draft").length,
  };
}

/** «Activo: 2, Cerrado: 1»: cuántos proyectos hay en cada estado. */
export function proyectosPorEstado(proyectos: readonly ProjectItem[]) {
  const cuenta = new Map<string, number>();
  for (const { status } of proyectos) cuenta.set(status, (cuenta.get(status) ?? 0) + 1);
  return [...cuenta].map(([estado, n]) => `${getProjectStatusLabel(estado)}: ${n}`).join(", ");
}

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Los que siguen sin resolver, también los que esperan respuesta. */
export const ticketsAbiertos = (tickets: readonly SupportTicketItem[]) =>
  tickets.filter((t) => t.status === "open" || t.status === "in_progress" || t.status === "pending");
