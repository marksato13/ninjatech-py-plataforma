"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock } from "lucide-react";

import { decideChange, type SupportTicketItem } from "@/lib/api";
import { askReason, confirmApprove, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";

import { CabeceraCambio, DecisionDelCliente, Estimacion } from "./comunes";
import { esperaDecision, fmtHoras } from "./datos";
import styles from "./cambio.module.css";

type Decision = { decision: "approved" | "rejected"; nota: string | null };

/** La caja del cambio en el portal del cliente: ver la estimación y aprobarla o rechazarla. */
export function CambioCliente({ ticket, onActualizado }: { ticket: SupportTicketItem; onActualizado: (t: SupportTicketItem) => void }) {
  const queryClient = useQueryClient();
  // Si el rechazo no llega, su motivo se ofrece otra vez en vez de perderse.
  const [motivoPendiente, setMotivoPendiente] = useState("");
  const enviando = useRef(false);

  const decidir = useMutation({
    mutationFn: (v: Decision) => decideChange(ticket.id, v.decision, v.nota),
    onSuccess: (t, v) => {
      setMotivoPendiente("");
      notifySuccess(v.decision === "approved" ? "Estimación aprobada" : "Rechazo enviado al equipo");
      onActualizado(t);
      void queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
    },
    onError: (err, v) => {
      if (v.nota) setMotivoPendiente(v.nota);
      notifyError("No se pudo registrar tu decisión", err instanceof Error ? err.message : undefined);
    },
    onSettled: () => { enviando.current = false; },
  });

  function mandar(v: Decision) {
    if (enviando.current || decidir.isPending) return;
    enviando.current = true;
    decidir.mutate(v);
  }

  async function aprobar() {
    if (enviando.current || decidir.isPending) return;
    const ok = await confirmApprove({
      title: "¿Apruebas esta estimación?",
      text: `${fmtHoras(ticket.estimate_hours ?? 0)} para «${ticket.title}». El equipo lo planificará como trabajo de un proyecto.`,
      confirmText: "Aprobar",
    });
    if (ok) mandar({ decision: "approved", nota: null });
  }

  async function rechazar() {
    if (enviando.current || decidir.isPending) return;
    const nota = await askReason({
      title: "¿Por qué la rechazas?",
      text: "El equipo verá tu motivo y podrá enviarte una estimación nueva.",
      placeholder: "Por ejemplo: esperaba menos horas, o falta incluir el reporte en PDF",
      confirmText: "Rechazar estimación",
      inicial: motivoPendiente,
    });
    if (nota !== null) mandar({ decision: "rejected", nota });
  }

  return (
    <div className={styles.caja}>
      <CabeceraCambio titulo="Tu solicitud de cambio" ticket={ticket} />

      {ticket.estimate_hours == null ? (
        <p className={`muted-small ${styles.espera}`}>
          <Clock size={14} aria-hidden="true" /> El equipo está estimando cuánto trabajo lleva. Te avisaremos aquí.
        </p>
      ) : (
        <Estimacion ticket={ticket} />
      )}

      <DecisionDelCliente ticket={ticket} />

      {esperaDecision(ticket) ? (
        <div className="panel-actions">
          <button className="button button-success" type="button" disabled={decidir.isPending} onClick={aprobar}>
            <CheckCircle2 size={14} aria-hidden="true" /> Aprobar
          </button>
          <button className="button button-secondary" type="button" disabled={decidir.isPending} onClick={rechazar}>
            Rechazar
          </button>
        </div>
      ) : null}
      {motivoPendiente && esperaDecision(ticket) ? (
        <p className={`form-error ${styles.texto}`} role="status">Tu rechazo no se envió. Al pulsar Rechazar, tu motivo sigue escrito.</p>
      ) : null}

      {ticket.client_decision === "rejected" ? (
        <p className={`muted-small ${styles.texto}`}>El equipo revisará tu motivo y puede enviarte una estimación nueva.</p>
      ) : null}
      {ticket.client_decision === "approved" && !ticket.converted_project_id ? (
        <p className={`muted-small ${styles.texto}`}>Aprobado. El equipo lo está planificando.</p>
      ) : null}
      {ticket.converted_project_id ? (
        <Link className={`button button-secondary ${styles.enlace}`} href={`/portal/projects/${ticket.converted_project_id}`}>
          Ver el proyecto
        </Link>
      ) : null}
    </div>
  );
}
