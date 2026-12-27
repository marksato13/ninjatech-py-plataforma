import type { SupportTicketItem } from "@/lib/api";
import { isOpenTicket, utcMillis } from "@/lib/dashboard-filters";
import { getTicketStatusLabel } from "@/lib/labels";

export const STATUSES = ["open", "in_progress", "pending", "resolved", "closed"];
export const TICKET_VIEWS = ["unresolved", ...STATUSES];
export const PRIORIDADES = ["low", "medium", "high", "critical"];

export const viewLabel = (value: string) => value === "unresolved" ? "Sin resolver" : getTicketStatusLabel(value);
export const matchesStatus = (ticket: SupportTicketItem, status: string) =>
  status === "unresolved" ? isOpenTicket(ticket) : ticket.status === status;

export const SLA_HOURS: Record<string, number> = { critical: 4, high: 8, medium: 24, low: 72 };

export function isOverdue(ticket: SupportTicketItem): boolean {
  if (!isOpenTicket(ticket)) return false;
  const sla = SLA_HOURS[ticket.priority];
  if (!sla || !ticket.opened_at) return false;
  const hoursOpen = (Date.now() - utcMillis(ticket.opened_at)) / 3600000;
  return hoursOpen > sla;
}

export function hoursOpen(ticket: SupportTicketItem): string {
  if (!ticket.opened_at) return "—";
  const end = isOpenTicket(ticket) ? Date.now() : ticket.closed_at ? utcMillis(ticket.closed_at) : NaN;
  const h = Math.floor((end - utcMillis(ticket.opened_at)) / 3600000);
  if (!Number.isFinite(h) || h < 0) return "—";
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export const motivo = (err: unknown) => (err instanceof Error ? err.message : undefined);
