"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { getMe, getProjectTasks, type ProjectTaskItem } from "@/lib/api";
import { CreateTaskDialog } from "./create-task-dialog";
import { positiveId } from "@/lib/task-evidence";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";
import { contarPorEstado, proyectosDeTareas } from "@/components/tasks/mis-tareas/datos";
import { FiltrosTareas } from "@/components/tasks/mis-tareas/filtros";
import { IssuesGitHub } from "@/components/tasks/mis-tareas/github";
import { ListaTareas } from "@/components/tasks/mis-tareas/lista";

export default function MisTareasPage() {
  return <Suspense fallback={<p role="status">Cargando tareas…</p>}><TaskList /></Suspense>;
}

function TaskList() {
  const selectedId = positiveId(useSearchParams().get("tarea"));
  const { nivelDeRuta } = useMiAcceso();
  const writable = nivelDeRuta("/dashboard/mis-tareas") === "write";
  const [editing, setEditing] = useState<ProjectTaskItem | null>(null);
  const selectedRow = useRef<HTMLDivElement>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [showTeam, setShowTeam] = useState(false);
  /** Propio, y no el filtro de proyecto de los issues: cada panel trae sus
      proyectos de una fuente distinta y compartirlo dejaría a uno de los dos
      filtrando por un proyecto que su lista no contiene. */
  const [tareaProyecto, setTareaProyecto] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const me = useQuery({ queryKey: QK.me(), queryFn: getMe });
  const admin = me.data?.role === "admin" || me.data?.role === "super_admin";
  const canReadTasks = me.isSuccess && Boolean(me.data.id) && (admin || me.data.role === "collaborator");

  const { data: assignments = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: QK.myTasks(),
    queryFn:  () => getProjectTasks(),
    enabled: canReadTasks,
  });

  const selected = selectedId && !error ? assignments.find(task => task.id === selectedId) : null;
  useEffect(() => {
    if (!selectedRow.current) return;
    selectedRow.current?.focus({ preventScroll: true });
    selectedRow.current?.scrollIntoView({ block: "center" });
  }, [selected?.id]);

  // Una recarga fallida puede conservar el último perfil y ambas listas en caché.
  if (me.isError || me.isPending) {
    return (
      <section className="page-stack">
        <h2>Mis tareas</h2>
        {me.isError ? (
          <div className="panel" role="alert">
            No pudimos comprobar tu perfil.{" "}
            <button type="button" className="button button-ghost" disabled={me.isFetching}
              onClick={() => void me.refetch()}>Reintentar</button>
          </div>
        ) : <p role="status">Cargando perfil…</p>}
      </section>
    );
  }
  if (!canReadTasks) return null;

  const tasks = selectedId ? (selected ? [selected] : []) :
    admin && showTeam ? assignments : assignments.filter((task) => task.assigned_user_id === me.data?.id);
  const proyectos = proyectosDeTareas(tasks);

  // Cambiar de «asignadas a mí» a «todas» puede dejar fuera el proyecto
  // elegido, y entonces la lista saldría vacía sin que se vea por qué.
  if (tareaProyecto !== null && !proyectos.has(tareaProyecto)) {
    setTareaProyecto(null);
  }

  const filtered = tasks.filter((t) =>
    (selectedId || !statusFilter || t.status === statusFilter) &&
    (selectedId || tareaProyecto === null || t.project_id === tareaProyecto)
  );
  const counts = contarPorEstado(tasks);

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Mis tareas</h2>
        </div>
        {admin && writable && !selectedId && <button className="button button-primary" onClick={() => setCreating(true)}>Nueva tarea</button>}
        <span className="muted-small">
          {tasks.length} {tasks.length === 1 ? "tarea interna" : "tareas internas"}
        </span>
      </div>

      {selectedId ? <div className="panel-actions">
        <Link className="button button-secondary" href="/dashboard/mis-tareas">Ver todas mis tareas</Link>
        {!isLoading && !error && !selected && <p role="status">Esta tarea ya no está disponible para ti.</p>}
      </div> : <>
        <div className="metrics-grid">
          {[
            { label: "Pendientes", value: counts.pending },
            { label: "En curso",   value: counts.in_progress },
            { label: "Hechas",     value: counts.done },
            { label: "Total interno", value: tasks.length },
          ].map((kpi) => (
            <article className="metric-card panel" key={kpi.label}>
              <p className="eyebrow">{kpi.label}</p>
              <strong>{kpi.value}</strong>
            </article>
          ))}
        </div>
        <FiltrosTareas
          admin={admin} verEquipo={showTeam} onVerEquipo={setShowTeam}
          estado={statusFilter} onEstado={setStatusFilter}
          proyectos={proyectos} proyecto={tareaProyecto} onProyecto={setTareaProyecto}
        />
      </>}
      <ListaTareas
        tareas={filtered}
        consulta={{ cargando: isLoading, error, recargando: isFetching, reintentar: () => void refetch() }}
        vacio={selectedId && !selected ? null : `No tienes tareas${statusFilter ? " con ese estado" : ""}${
          tareaProyecto !== null ? ` en ${proyectos.get(tareaProyecto) ?? "ese proyecto"}` : ""} todavía.`}
        admin={admin}
        escribe={writable}
        verEquipo={admin && showTeam}
        seleccion={{ id: selectedId, ref: selectedRow }}
        onEditar={setEditing}
      />
      <IssuesGitHub userId={me.data.id} estado={statusFilter} onEstado={setStatusFilter} />
      {(creating || editing) && admin && writable && !error && <CreateTaskDialog userId={me.data.id} task={editing ?? undefined}
        onClose={() => { setEditing(null); setCreating(false); }} />}
    </section>
  );
}
