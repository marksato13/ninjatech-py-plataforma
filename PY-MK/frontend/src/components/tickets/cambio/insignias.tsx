import { ShieldCheck } from "lucide-react";

import type { SupportTicketItem, TicketKind } from "@/lib/api";
import { diaSinHora } from "@/components/portal/etiquetas";
import { faseCambio } from "./datos";

export function BadgeTipo({ kind }: { kind?: TicketKind | null }) {
  return kind === "cambio" ? (
    <span className="badge badge-info">Cambio</span>
  ) : (
    <span className="badge badge-draft">Incidencia</span>
  );
}

export function BadgeFase({ ticket }: { ticket: SupportTicketItem }) {
  const f = faseCambio(ticket);
  return <span className={`badge ${f.clase}`}>{f.texto}</span>;
}

/** Incidencia sobre un sistema aún en garantía: hasta cuándo cubre. */
export function AvisoGarantia({ ticket }: { ticket: SupportTicketItem }) {
  if (ticket.kind !== "incidencia" || !ticket.warranty_until) return null;
  return (
    <span className="badge badge-approved">
      <ShieldCheck size={12} aria-hidden="true" /> En garantía hasta {diaSinHora(ticket.warranty_until)}
    </span>
  );
}
