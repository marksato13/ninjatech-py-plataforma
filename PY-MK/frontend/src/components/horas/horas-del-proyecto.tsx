"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { diaDeLima } from "@/components/ordenes/etiquetas";
import { mensajeError } from "@/components/ninja-dev/etiquetas";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { getTimeSummary } from "@/lib/api";
import { QK } from "@/lib/query-keys";

import { inicioDeMes, textoHoras } from "./datos";
import s from "./horas.module.css";

/**
 * D-43: horas del equipo en un proyecto, por persona, para quien lo administra.
 * Por defecto, el mes en curso de Lima. Lo pide solo la vista de gestión: el
 * servidor responde 403 a cualquier otro rol.
 */
export function HorasDelProyecto({ projectId }: { projectId: number }) {
  const hoy = diaDeLima();
  const [desde, setDesde] = useState(inicioDeMes(hoy));
  const [hasta, setHasta] = useState(hoy);
  const filtro = { project_id: projectId, date_from: desde || undefined, date_to: hasta || undefined };
  const q = useQuery({ queryKey: QK.timeSummary(filtro), queryFn: () => getTimeSummary(filtro) });
  const total = q.data?.reduce((t, f) => t + f.minutes, 0) ?? 0;

  return (
    <article className="panel" aria-labelledby={`horas-proyecto-${projectId}`}>
      <div className="section-heading">
        <h3 id={`horas-proyecto-${projectId}`}>Horas del equipo</h3>
      </div>
      <div className={s.filtros}>
        <label className={s.campo}><span>Desde</span>
          <input type="date" value={desde} max={hasta || hoy} onChange={e => setDesde(e.target.value)} />
        </label>
        <label className={s.campo}><span>Hasta</span>
          <input type="date" value={hasta} min={desde} max={hoy} onChange={e => setHasta(e.target.value)} />
        </label>
      </div>
      {q.isPending ? <LoadingState>Cargando horas…</LoadingState>
        : q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} retrying={q.isFetching}>
            No se pudieron cargar las horas: {mensajeError(q.error)}
          </ErrorState>
        ) : q.data.length === 0 ? <p className="muted-small">Nadie anotó horas en este proyecto en esas fechas.</p>
        : (
          <table className={s.tabla}>
            <caption className="sr-only">Horas por persona</caption>
            <thead><tr><th scope="col">Persona</th><th scope="col">Horas</th></tr></thead>
            <tbody>
              {q.data.map(f => <tr key={f.user_id}><td>{f.user_name}</td><td>{textoHoras(f.minutes)}</td></tr>)}
            </tbody>
            <tfoot><tr><th scope="row">Total</th><td><strong>{textoHoras(total)}</strong></td></tr></tfoot>
          </table>
        )}
    </article>
  );
}
