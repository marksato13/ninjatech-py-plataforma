"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createProjectLink, deleteProjectLink, getProjectLinks, getProjects, type RelacionProyecto, type TipoRelacion } from "@/lib/api";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { getProjectStatusLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { AvisoBloque } from "@/components/proyectos/aviso-bloque";

const TIPOS: Record<TipoRelacion, string> = {
  migration: "Es la migración de",
  depends_on: "Depende de",
  continues: "Es la continuación de",
  part_of: "Es parte de",
  maintains: "Da mantenimiento a",
  related: "Está relacionado con",
};
const mensaje = (e: unknown) => (e instanceof Error ? e.message : undefined);

/** Qué es este proyecto respecto de otros. El cliente no lo ve. */
export function RelacionesProyecto({ projectId }: { projectId: number }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: QK.projectLinks(projectId), queryFn: () => getProjectLinks(projectId) });
  const proyectos = useQuery({ queryKey: QK.projects(), queryFn: getProjects });
  const [tipo, setTipo] = useState<TipoRelacion>("migration");
  const [otro, setOtro] = useState("");
  const [nota, setNota] = useState("");
  // La relación se lee en los dos proyectos: se refrescan todas.
  const refrescar = () => qc.invalidateQueries({ queryKey: ["project-links"] });

  const crear = useMutation({
    mutationFn: () => createProjectLink(projectId, { to_project_id: Number(otro), kind: tipo, note: nota.trim() || null }),
    onSuccess: () => {
      setOtro("");
      setNota("");
      notifySuccess("Relación guardada");
      return refrescar();
    },
    onError: (e) => notifyError("No se pudo guardar la relación", mensaje(e)),
  });
  const quitar = useMutation({
    mutationFn: (id: number) => deleteProjectLink(projectId, id),
    onSuccess: refrescar,
    onError: (e) => notifyError("No se pudo quitar", mensaje(e)),
  });

  async function pedirQuitar(r: RelacionProyecto) {
    const ok = await confirmAction({
      title: "Quitar relación", text: `${r.label} ${r.project_name}. Los proyectos no se borran.`, confirmText: "Quitar",
    });
    if (ok) quitar.mutate(r.id);
  }
  function enviar(e: FormEvent) {
    e.preventDefault();
    crear.mutate();
  }

  return (
    <article className="panel">
      <div className="panel-head"><h3>Relación con otros proyectos</h3></div>
      {q.isError ? <AvisoBloque que="las relaciones" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} /> : null}
      {q.data && q.data.length === 0 ? <p className="muted-small">Todavía no tiene.</p> : null}
      <ul className="m-0 grid list-none gap-2 p-0">
        {(q.data ?? []).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {r.label}{" "}
              <Link className="underline" href={`/dashboard/projects/${r.project_id}`}>{r.project_name}</Link>{" "}
              <span className="muted-small">({getProjectStatusLabel(r.project_status)}){r.note ? ` ${r.note}` : ""}</span>
            </span>
            <button
              className="button button-ghost button-sm"
              type="button"
              disabled={quitar.isPending}
              aria-label={`Quitar relación con ${r.project_name}`}
              onClick={() => pedirQuitar(r)}
            >
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <form className="entity-form mt-3" onSubmit={enviar}>
        <label>
          Este proyecto
          <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoRelacion)}>
            {(Object.keys(TIPOS) as TipoRelacion[]).map((t) => <option key={t} value={t}>{TIPOS[t]}</option>)}
          </select>
        </label>
        <label>
          Otro proyecto
          <select value={otro} onChange={(e) => setOtro(e.target.value)} required>
            <option value="">{proyectos.isError ? "No se pudieron cargar" : "Elige uno"}</option>
            {(proyectos.data ?? []).filter((p) => p.id !== projectId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {/* Lo escrito en la nota se conserva mientras se reintenta la lista. */}
        {proyectos.isError ? (
          <AvisoBloque que="los proyectos para relacionar" error={proyectos.error}
            onRetry={() => void proyectos.refetch()} retrying={proyectos.isFetching} />
        ) : null}
        <label>
          Nota, opcional
          <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={255} />
        </label>
        <button className="button button-primary" type="submit" disabled={!otro || crear.isPending}>
          {crear.isPending ? "Guardando…" : "Relacionar"}
        </button>
      </form>
    </article>
  );
}
