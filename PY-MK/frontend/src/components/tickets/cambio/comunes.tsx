import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";

import type { SupportTicketItem, TicketKind } from "@/lib/api";
import { diaSinHora, fecha } from "@/components/portal/etiquetas";

import { faseCambio, fmtHoras } from "./datos";
import styles from "./cambio.module.css";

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
    <span className={`badge badge-approved ${styles.insignia}`}>
      <ShieldCheck size={12} aria-hidden="true" /> En garantía hasta {diaSinHora(ticket.warranty_until)}
    </span>
  );
}

/** Cabecera de la caja: quién la mira y en qué punto está el cambio. */
export function CabeceraCambio({ titulo, ticket }: { titulo: string; ticket: SupportTicketItem }) {
  return (
    <div className={styles.cabecera}>
      <span className="eyebrow m-0">{titulo}</span>
      <BadgeFase ticket={ticket} />
    </div>
  );
}

export function Estimacion({ ticket }: { ticket: SupportTicketItem }) {
  if (ticket.estimate_hours == null) return null;
  return (
    <div className={styles.bloque}>
      <span className="card-label">Estimación</span>
      <strong className={styles.horas}>{fmtHoras(ticket.estimate_hours)}</strong>
      {ticket.estimate_note ? <p className={`doc-summary ${styles.texto}`}>{ticket.estimate_note}</p> : null}
      {ticket.estimated_at ? <span className="muted-small">Estimado el {fecha(ticket.estimated_at)}</span> : null}
    </div>
  );
}

export function DecisionDelCliente({ ticket }: { ticket: SupportTicketItem }) {
  if (!ticket.client_decision) return null;
  const aprobado = ticket.client_decision === "approved";
  return (
    <div className={styles.bloque}>
      <span className="card-label">Decisión del cliente</span>
      <span className={`badge ${aprobado ? "badge-approved" : "badge-rejected"} ${styles.insignia}`}>
        {aprobado ? <CheckCircle2 size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
        {aprobado ? "Aprobó" : "Rechazó"}
        {ticket.client_decision_at ? ` · ${fecha(ticket.client_decision_at)}` : ""}
      </span>
      {ticket.client_decision_note ? <p className={`doc-summary ${styles.texto}`}>«{ticket.client_decision_note}»</p> : null}
    </div>
  );
}
