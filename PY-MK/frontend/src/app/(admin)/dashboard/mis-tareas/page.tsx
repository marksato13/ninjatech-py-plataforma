"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ListChecks, Pencil, Ticket, ClipboardCheck } from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getMe, getProjectTasks, updateMyTaskStatus, type ProjectTaskItem } from "@/lib/api";
import { getMyGitHubTasks } from "@/lib/api/projects";
import { CreateTaskDialog } from "./create-task-dialog";
import { notifyError } from "@/lib/alerts";
import { evidenceLabel, evidenceUrl, positiveId } from "@/lib/task-evidence";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { assigneeLabel } from "@/lib/task-assignees";
import { QK } from "@/lib/query-keys";
import { groupGitHubTasksByProject, ISSUE_STATUS_HELP, issueRepository, issueRows, type IssueLinkFilter } from "@/lib/github-task-families";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

const SIN_HITO = "Sin hito asignado";

const STATUS_LABEL: Record<string, string> = {
  pending:     "Pendiente",
  in_progress: "En curso",
  done:        "Hecha",
};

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
  const refreshIssues = useRef<HTMLButtonElement>(null);
  const [linkFilter, setLinkFilter] = useState<IssueLinkFilter>("all");
  const [projectFilter, setProjectFilter] = useState<number | null>(null);
  const [repositoryFilter, setRepositoryFilter] = useState<number | null>(null);
  const [showTeam, setShowTeam] = useState(false);
  /** Propio, y no el `projectFilter` de los issues: cada panel trae sus
      proyectos de una fuente distinta y compartirlo dejaría a uno de los dos
      filtrando por un proyecto que su lista no contiene. */
  const [tareaProyecto, setTareaProyecto] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const me = useQuery({ queryKey: QK.me(), queryFn: getMe });
  const admin = me.data?.role === "admin" || me.data?.role === "super_admin";
  const canReadTasks = me.isSuccess && Boolean(me.data.id) && (admin || me.data.role === "collaborator");
  const qc = useQueryClient();

  const mover = useMutation({
    mutationFn: ({ id, status }: { id: number; status: "pending" | "in_progress" | "done" }) =>
      updateMyTaskStatus(id, status),
    onSuccess: async (task) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: QK.myTasks() }),
        qc.invalidateQueries({ queryKey: QK.tracking(task.project_id) }),
        qc.invalidateQueries({ queryKey: QK.portalProjectTasks(task.project_id) }),
      ]);
    },
    onError: (e: unknown) =>
      notifyError("No se pudo cambiar el estado", e instanceof Error ? e.message : undefined),
  });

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
  const github = useQuery({
    queryKey: QK.myGitHubTasks(me.data?.id),
    queryFn: getMyGitHubTasks,
    enabled: canReadTasks,
    staleTime: 60_000,
    retry: false,
  });
  // Mantén todas las opciones al cambiar de estado, incluso con cero coincidencias.
  const projects = useMemo(() => {
    const names = new Map<number, string>();
    for (const issue of github.data?.issues ?? []) names.set(issue.project_id, issue.project_name);
    return new Map([...names].sort(([a, left], [b, right]) => left.localeCompare(right, "es") || a - b));
  }, [github.data]);
  const repositories = useMemo(() => {
    const names = new Map<number, string>();
    for (const issue of github.data?.issues ?? []) {
      if (projectFilter !== null && issue.project_id !== projectFilter) continue;
      if (!names.has(issue.repository_id)) names.set(issue.repository_id, issueRepository(issue));
    }
    return names;
  }, [github.data, projectFilter]);
  // Al actualizar, descarta filtros que ya no tienen opciones disponibles.
  if (github.isSuccess && projectFilter !== null && !projects.has(projectFilter)) {
    setProjectFilter(null);
  }
  if (github.isSuccess && repositoryFilter !== null && !repositories.has(repositoryFilter)) {
    setRepositoryFilter(null);
  }
  const groups = useMemo(
    () => groupGitHubTasksByProject(github.data?.issues ?? [], statusFilter, repositoryFilter, linkFilter, projectFilter),
    [github.data, statusFilter, repositoryFilter, linkFilter, projectFilter],
  );
  const partial = Boolean(github.data?.unavailable_repositories);
  const totalIssues = groups.reduce((count, group) => count + group.items.length, 0);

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
  // Las opciones salen de `tasks` y no de `filtered`: si salieran de la lista
  // ya filtrada, elegir un proyecto dejaría una sola opción en el desplegable
  // y no habría forma de volver a otro.
  const proyectosDeTareas = new Map<number, string>();
  for (const t of tasks) {
    if (t.project_name) proyectosDeTareas.set(t.project_id, t.project_name);
  }
  const opcionesProyecto = [...proyectosDeTareas].sort(
    ([a, izq], [b, der]) => izq.localeCompare(der, "es") || a - b,
  );

  // Cambiar de «asignadas a mí» a «todas» puede dejar fuera el proyecto
  // elegido, y entonces la lista saldría vacía sin que se vea por qué.
  if (tareaProyecto !== null && !proyectosDeTareas.has(tareaProyecto)) {
    setTareaProyecto(null);
  }

  const filtered = tasks.filter((t) =>
    (selectedId || !statusFilter || t.status === statusFilter) &&
    (selectedId || tareaProyecto === null || t.project_id === tareaProyecto)
  );

  const pendingCount    = tasks.filter((t) => t.status === "pending").length;
  const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
  const doneCount       = tasks.filter((t) => t.status === "done").length;

  return (
    <section className="page-stack">
      {/* Encabezado */}
      <div className="section-heading">
        <div>
          <h2>Mis tareas</h2>
        </div>
        {admin && writable && !selectedId && <button className="button button-primary" onClick={() => setCreating(true)}>Nueva tarea</button>}
        <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
          {tasks.length} {tasks.length === 1 ? "tarea interna" : "tareas internas"}
        </span>
      </div>

      {selectedId ? <div className="panel-actions">
        <Link className="button button-secondary" href="/dashboard/mis-tareas">Ver todas mis tareas</Link>
        {!isLoading && !error && !selected && <p role="status">Esta tarea ya no está disponible para ti.</p>}
      </div> : <>
      {/* KPIs */}
      <div className="metrics-grid">
        {[
          { label: "Pendientes", value: pendingCount },
          { label: "En curso",   value: inProgressCount },
          { label: "Hechas",     value: doneCount },
          { label: "Total interno", value: tasks.length },
        ].map((kpi) => (
          <article className="metric-card panel" key={kpi.label}>
            <p className="eyebrow">{kpi.label}</p>
            <strong>{kpi.value}</strong>
          </article>
        ))}
      </div>

      {/* Filtro */}
      <div className="panel-actions">
        {admin && (
          <select aria-label="Alcance de las tareas" value={showTeam ? "team" : "mine"} onChange={(e) => setShowTeam(e.target.value === "team")}>
            <option value="mine">Asignadas a mí</option>
            <option value="team">Todas las tareas internas</option>
          </select>
        )}
        <select aria-label="Filtrar por estado" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Todos los estados</option>
          <option value="pending">Pendientes</option>
          <option value="in_progress">En curso</option>
          <option value="done">Hechas</option>
        </select>
        {opcionesProyecto.length > 1 && (
          <select
            aria-label="Filtrar las tareas internas por proyecto"
            value={tareaProyecto ?? ""}
            onChange={(e) => setTareaProyecto(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Todos los proyectos</option>
            {opcionesProyecto.map(([id, nombre]) => (
              <option key={id} value={id}>{nombre}</option>
            ))}
          </select>
        )}
      </div>

      </>}
      {/* Lista */}
      <article className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Asignaciones</p>
            <h3>Tareas de tus proyectos</h3>
          </div>
        </div>

        {error && <ErrorState onRetry={() => void refetch()} retrying={isFetching}>No se pudieron cargar las tareas.</ErrorState>}

        {isLoading ? (
          <LoadingState>Cargando tareas…</LoadingState>
        ) : error || (selectedId && !selected) ? null : filtered.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title={`No tienes tareas${statusFilter ? " con ese estado" : ""}${
              tareaProyecto !== null ? ` en ${proyectosDeTareas.get(tareaProyecto) ?? "ese proyecto"}` : ""} todavía.`}
          />
        ) : (
          <div className="table-like">
            <div className="table-row table-head !grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_160px_minmax(0,2fr)] max-[900px]:!hidden">
              <span>Tarea</span>
              <span>Proyecto</span>
              <span>Responsable</span>
              <span>Estado</span>
              <span>Descripción</span>
            </div>
            {filtered.map((task) => (
              <div
                className="table-row items-center !grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_160px_minmax(0,2fr)] max-[900px]:!grid-cols-1"
                key={task.id}
                ref={selectedId === task.id ? selectedRow : null}
                tabIndex={selectedId === task.id ? -1 : undefined}
              >
                <span>
                  <small className="block tabular-nums text-[var(--muted)]">Tarea #{task.id}</small>
                  <strong className="font-semibold">{task.title}</strong>
                  {admin && writable && (
                    <button type="button" className="button button-ghost button-sm mt-1 flex gap-1"
                      aria-label={`Editar tarea ${task.id}, ${task.title}`} onClick={() => setEditing(task)}>
                      <Pencil size={14} aria-hidden="true" /> Editar
                    </button>
                  )}
                </span>
                <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>{task.project_name}</span>
                <span style={{ color: "var(--muted)", fontSize: "0.82rem", overflowWrap: "anywhere" }}>
                  {admin && showTeam ? assigneeLabel(task.assigned_user_id, task.assigned_user_name) : task.assigned_user_name}
                </span>
                <span>
                  <select
                    aria-label={`Estado de la tarea ${task.id}, ${task.title}`}
                    value={task.status}
                    disabled={!writable || mover.isPending}
                    onChange={(e) =>
                      mover.mutate({ id: task.id, status: e.target.value as "pending" | "in_progress" | "done" })
                    }
                  >
                    <option value="pending">{STATUS_LABEL.pending}</option>
                    <option value="in_progress">{STATUS_LABEL.in_progress}</option>
                    <option value="done">{STATUS_LABEL.done}</option>
                  </select>
                </span>
                <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
                  {task.description || (!task.evidence && "—")}
                  {task.evidence && <EvidenceLink evidence={task.evidence} />}
                </span>
              </div>
            ))}
          </div>
        )}
      </article>
      <article className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">GitHub</p>
            <h3>Mis issues asignados</h3>
          </div>
          {github.isSuccess && github.data.issues.length > 0 && (
            <span className="muted-small" role="status">
              {totalIssues} {totalIssues === 1 ? "issue" : "issues"}{partial ? " · Parcial" : ""}
            </span>
          )}
          <button ref={refreshIssues} type="button" className="button" disabled={github.isFetching}
            onClick={() => void github.refetch()}>
            Actualizar issues
          </button>
        </div>
        {github.isSuccess && (repositories.size > 0 || statusFilter === "in_progress") && (
          <p className="muted-small">{ISSUE_STATUS_HELP}</p>
        )}
        {github.isSuccess && (repositories.size > 0 || linkFilter !== "all") && (
          <div className="panel-actions">
            {projects.size > 1 && (
              <select
                aria-label="Proyecto de GitHub"
                value={projectFilter ?? ""}
                onChange={(e) => setProjectFilter(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Todos los proyectos</option>
                {Array.from(projects, ([id, name]) => (
                  <option key={id} value={id}>#{id} · {name}</option>
                ))}
              </select>
            )}
            {repositories.size > 1 && (
              <select
                aria-label="Repositorio de GitHub"
                value={repositoryFilter ?? ""}
                onChange={(e) => setRepositoryFilter(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Todos los repositorios</option>
                {Array.from(repositories, ([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            )}
            <select
              aria-label="Vínculos de GitHub"
              value={linkFilter}
              onChange={(e) => setLinkFilter(e.target.value as IssueLinkFilter)}
            >
              <option value="all">Todos los issues</option>
              <option value="missing-branch">Sin rama declarada</option>
              <option value="missing-milestone">Sin hito asignado</option>
              <option value="missing-both">Sin hito ni rama declarada</option>
              <option value="complete">Con hito y rama</option>
            </select>
          </div>
        )}
        <div aria-live="polite">
          {github.isFetching && <p>Cargando issues de GitHub…</p>}
          {github.isError && !github.isFetching && (
            <p className="form-error">No se pudieron actualizar los issues de GitHub. Vuelve a intentarlo.</p>
          )}
          {github.isSuccess && !github.isFetching && partial && (
            <p className="form-error">
              No se pudieron consultar todos los repositorios. Los resultados pueden estar incompletos.
            </p>
          )}
          {github.isSuccess && !github.isFetching && totalIssues === 0 && (
            <div className="panel-actions">
              <p className="empty-state">{partial
                ? "Sin coincidencias en los datos disponibles."
                : github.data.issues.length > 0
                  ? "No hay issues que coincidan con los filtros seleccionados."
                  : "No hay issues visibles para tu cuenta. Si esperabas verlos, revisa tu acceso al repositorio y la configuración de tareas en ninjatech.json."}</p>
              {statusFilter && github.data.issues.length > 0 && <button type="button" className="button" onClick={() => {
                setStatusFilter("");
                refreshIssues.current?.focus();
              }}>Ver todos los estados</button>}
            </div>
          )}
        </div>
        {!github.isError && totalIssues > 0 && (
          <div className="tareas-github">
            {groups.map(({ projectId, projectName, milestone, items, done }) => {
              const title = milestone === SIN_HITO ? `Hito «${milestone}»` : milestone ?? SIN_HITO;
              return (
                <section className="tareas-grupo" key={JSON.stringify([projectId, milestone])}>
                  <h4 className="tarea-proyecto"><span>#{projectId}</span> {projectName}</h4>
                  <header>
                    <p className="eyebrow" style={{ margin: 0 }}>{title}</p>
                    <span className="muted-small">{done} de {items.length} {items.length === 1 ? "cerrado" : "cerrados"}{partial ? " · Parcial" : ""}</span>
                  </header>
                  <ul className="tareas-lista">
                    {issueRows(items).map(({ issue, repository, hasVisibleParent, status }) => (
                      <li
                        className={hasVisibleParent ? "tarea tarea-sub" : "tarea"}
                        key={`${issue.repository_id}-${issue.number}`}
                      >
                        <a className="tarea-titulo" href={issue.url} target="_blank" rel="noopener noreferrer">
                          <span className="muted-small">{repository}#{issue.number}</span> {issue.title}
                        </a>
                        <span className={`badge ${status.badge} justify-self-start`}>
                          {status.label}
                        </span>

                        {/* El padre puede no ser tuyo: entonces esto es contexto,
                            no un enlace que invite a ir a la tarea de otra persona. */}
                        {issue.parent_number != null && (
                          <p className="tarea-meta">
                            Parte de {repository}#{issue.parent_number}
                            {issue.parent_title ? ` · ${issue.parent_title}` : ""}
                          </p>
                        )}

                        {issue.subtasks_total > 0 && (
                          <p className="tarea-progreso">
                            <span className="tarea-barra" aria-hidden="true">
                              <i style={{ width: `${Math.round((issue.subtasks_done / issue.subtasks_total) * 100)}%` }} />
                            </span>
                            {issue.subtasks_total === 1
                              ? (issue.subtasks_done ? "Subtarea cerrada" : "Subtarea pendiente")
                              : `${issue.subtasks_done} de ${issue.subtasks_total} subtareas`}
                          </p>
                        )}

                        <p className="tarea-meta">
                          {issue.project_name}
                          {issue.branch?.trim() ? ` · Rama: ${issue.branch}` : " · Sin rama declarada"}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </article>
      {(creating || editing) && admin && writable && !error && <CreateTaskDialog userId={me.data.id} task={editing ?? undefined}
        onClose={() => { setEditing(null); setCreating(false); }} />}
    </section>
  );
}

function EvidenceLink({ evidence }: { evidence: NonNullable<ProjectTaskItem["evidence"]> }) {
  const href = evidenceUrl(evidence);
  if (!href) return null;
  const Icon = evidence.kind === "ticket" ? Ticket : ClipboardCheck;
  return (
    <Link href={href} prefetch={false}
      className="flex items-start gap-2 py-2 font-semibold text-[var(--primary)] hover:underline">
      <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{evidenceLabel(evidence)}</span>
    </Link>
  );
}
