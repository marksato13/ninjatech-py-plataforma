"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { getRelatedProjects, type ProyectoDeSolucion } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { AvisoBloque } from "@/components/proyectos/aviso-bloque";

function Lista({ proyectos, conEmpresa }: { proyectos: ProyectoDeSolucion[]; conEmpresa?: boolean }) {
  if (!proyectos.length) return <p className="muted-small">Todavía no hay otros.</p>;
  return (
    <ul className="m-0 grid list-none gap-1 p-0">
      {proyectos.map((p) => (
        <li key={p.id} className="min-w-0 break-words">
          <Link className="underline" href={`/dashboard/projects/${p.id}`}>{p.name}</Link>
          {conEmpresa ? <span className="muted-small"> ({p.client_name ?? "sin cliente"})</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Otros proyectos de la misma empresa y de las mismas soluciones. */
export function ProyectosRelacionados({ projectId }: { projectId: number }) {
  const q = useQuery({ queryKey: QK.relatedProjects(projectId), queryFn: () => getRelatedProjects(projectId) });
  if (q.isLoading) return null;
  if (q.isError || !q.data) return (
    <article className="panel">
      <div className="panel-head"><h3>Proyectos relacionados</h3></div>
      <AvisoBloque que="los proyectos relacionados" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
    </article>
  );
  return (
    <article className="panel">
      <div className="panel-head flex-wrap">
        <h3>Proyectos relacionados</h3>
        <Link className="button button-ghost" href="/dashboard/soluciones">Ver soluciones</Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="min-w-0">
          <h4>De la misma empresa</h4>
          <Lista proyectos={q.data.same_client} />
        </section>
        {q.data.by_solution.map((s) => (
          <section key={s.id} className="min-w-0">
            <h4 className="break-words">{s.name}</h4>
            <Lista proyectos={s.projects} conEmpresa />
            {s.prospects.length ? <p className="muted-small">Posibles clientes: {s.prospects.length}</p> : null}
          </section>
        ))}
      </div>
    </article>
  );
}
