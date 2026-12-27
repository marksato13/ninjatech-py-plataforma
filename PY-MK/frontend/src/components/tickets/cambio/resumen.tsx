import { CheckCircle2, XCircle } from "lucide-react";

import type { SupportTicketItem } from "@/lib/api";
import { fecha } from "@/components/portal/etiquetas";
import { fmtHoras } from "./datos";
import s from "./cambio.module.css";

/** Lo que el equipo estimó. Lo ven igual el equipo y el cliente. */
export function Estimacion({ ticket }: { ticket: SupportTicketItem }) {
  if (ticket.estimate_hours == null) return null;
  return (
    <div className={s.bloque}>
      <span className="card-label">Estimación</span>
      <strong className={s.cifra}>{fmtHoras(ticket.estimate_hours)}</strong>
      {ticket.estimate_note ? <p className={`doc-summary ${s.sinMargen}`}>{ticket.estimate_note}</p> : null}
      {ticket.estimated_at ? <span className="muted-small">Estimado el {fecha(ticket.estimated_at)}</span> : null}
    </div>
  );
}

/** Qué decidió el cliente, cuándo y con qué motivo. */
export function DecisionDelCliente({ ticket }: { ticket: SupportTicketItem }) {
  if (!ticket.client_decision) return null;
  const aprobado = ticket.client_decision === "approved";
  return (
    <div className={s.bloque}>
      <span className="card-label">Decisión del cliente</span>
      <span className={`badge ${aprobado ? "badge-approved" : "badge-rejected"} ${s.alInicio}`}>
        {aprobado ? <CheckCircle2 size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
        {aprobado ? "Aprobó" : "Rechazó"}
        {ticket.client_decision_at ? ` · ${fecha(ticket.client_decision_at)}` : ""}
      </span>
      {ticket.client_decision_note ? (
        <p className={`doc-summary ${s.sinMargen}`}>«{ticket.client_decision_note}»</p>
      ) : null}
    </div>
  );
}
