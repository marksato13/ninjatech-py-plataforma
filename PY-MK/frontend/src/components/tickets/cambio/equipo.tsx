"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";

import type { SupportTicketItem } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { FormConvertir } from "./convertir";
import { FormEstimar } from "./estimar";
import { BadgeFase } from "./insignias";
import { DecisionDelCliente, Estimacion } from "./resumen";
import s from "./cambio.module.css";

/** Vista del equipo: estima mientras el cliente no aprueba y, si es admin, convierte en tarea. */
export function CambioEquipo({
  ticket,
  esAdmin,
  onActualizado,
}: {
  ticket: SupportTicketItem;
  esAdmin: boolean;
  onActualizado: (t: SupportTicketItem) => void;
}) {
  const queryClient = useQueryClient();
  const aprobado = ticket.client_decision === "approved";
  const convertido = !!ticket.converted_project_id;
  const puedeEstimar = !aprobado && !convertido;
  const puedeConvertir = esAdmin && aprobado && !convertido;

  function alTerminar(t: SupportTicketItem) {
    onActualizado(t);
    queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
    if (t.converted_project_id) queryClient.invalidateQueries({ queryKey: QK.projects() });
  }

  return (
    <div className={s.caja}>
      <div className={`row-center ${s.cabecera}`}>
        <span className="eyebrow m-0">Solicitud de cambio</span>
        <BadgeFase ticket={ticket} />
      </div>

      <Estimacion ticket={ticket} />
      <DecisionDelCliente ticket={ticket} />

      {puedeEstimar ? <FormEstimar ticket={ticket} onHecho={alTerminar} /> : null}

      {aprobado && !convertido && !esAdmin ? (
        <p className={`muted-small ${s.sinMargen}`}>Aprobado. Un administrador lo convertirá en tarea de un proyecto.</p>
      ) : null}

      {puedeConvertir ? <FormConvertir ticket={ticket} onHecho={alTerminar} /> : null}

      {convertido ? (
        <Link className={`button button-secondary ${s.alInicio}`} href={`/dashboard/projects/${ticket.converted_project_id}`}>
          Ver el proyecto
        </Link>
      ) : null}
    </div>
  );
}
