"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock } from "lucide-react";

import { decideChange, type SupportTicketItem } from "@/lib/api";
import { askReason, confirmApprove, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { fmtHoras } from "./datos";
import { BadgeFase } from "./insignias";
import { DecisionDelCliente, Estimacion } from "./resumen";
import s from "./cambio.module.css";

/**
 * Vista del cliente: ve la estimación y la aprueba o la rechaza con un motivo.
 * Si el rechazo no llega al equipo, el motivo escrito se ofrece otra vez al reintentar.
 */
export function CambioCliente({
  ticket,
  onActualizado,
}: {
  ticket: SupportTicketItem;
  onActualizado: (t: SupportTicketItem) => void;
}) {
  const queryClient = useQueryClient();
  const [motivoSinEnviar, setMotivoSinEnviar] = useState("");
  const decidir = useMutation({
    mutationFn: (v: { decision: "approved" | "rejected"; nota: string | null }) => decideChange(ticket.id, v.decision, v.nota),
    onSuccess: (t, v) => {
      notifySuccess(v.decision === "approved" ? "Estimación aprobada" : "Rechazo enviado al equipo");
      setMotivoSinEnviar("");
      onActualizado(t);
      queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
    },
    onError: (err) => notifyError("No se pudo registrar tu decisión", err instanceof Error ? err.message : undefined),
  });

  async function aprobar() {
    if (decidir.isPending) return;
    const ok = await confirmApprove({
      title: "¿Apruebas esta estimación?",
      text: `${fmtHoras(ticket.estimate_hours ?? 0)} para «${ticket.title}». El equipo lo planificará como trabajo de un proyecto.`,
      confirmText: "Aprobar",
    });
    if (ok) decidir.mutate({ decision: "approved", nota: null });
  }

  async function rechazar() {
    if (decidir.isPending) return;
    const nota = await askReason({
      title: "¿Por qué la rechazas?",
      text: "El equipo verá tu motivo y podrá enviarte una estimación nueva.",
      placeholder: "Por ejemplo: esperaba menos horas, o falta incluir el reporte en PDF",
      confirmText: "Rechazar estimación",
      initialValue: motivoSinEnviar,
    });
    if (nota === null) return;
    setMotivoSinEnviar(nota);
    decidir.mutate({ decision: "rejected", nota });
  }

  const esperando = ticket.estimate_hours != null && !ticket.client_decision;

  return (
    <div className={s.caja}>
      <div className={`row-center ${s.cabecera}`}>
        <span className="eyebrow m-0">Tu solicitud de cambio</span>
        <BadgeFase ticket={ticket} />
      </div>

      {ticket.estimate_hours == null ? (
        <p className={`muted-small ${s.esperando}`}>
          <Clock size={14} aria-hidden="true" /> El equipo está estimando cuánto trabajo lleva. Te avisaremos aquí.
        </p>
      ) : (
        <Estimacion ticket={ticket} />
      )}

      <DecisionDelCliente ticket={ticket} />

      {esperando ? (
        <div className="panel-actions">
          <button className="button button-success" type="button" disabled={decidir.isPending} onClick={aprobar}>
            <CheckCircle2 size={14} aria-hidden="true" /> Aprobar
          </button>
          <button className="button button-secondary" type="button" disabled={decidir.isPending} onClick={rechazar}>
            Rechazar
          </button>
        </div>
      ) : null}

      {ticket.client_decision === "rejected" ? (
        <p className={`muted-small ${s.sinMargen}`}>El equipo revisará tu motivo y puede enviarte una estimación nueva.</p>
      ) : null}
      {ticket.client_decision === "approved" && !ticket.converted_project_id ? (
        <p className={`muted-small ${s.sinMargen}`}>Aprobado. El equipo lo está planificando.</p>
      ) : null}
      {ticket.converted_project_id ? (
        <Link className={`button button-secondary ${s.alInicio}`} href={`/portal/projects/${ticket.converted_project_id}`}>
          Ver el proyecto
        </Link>
      ) : null}
    </div>
  );
}
