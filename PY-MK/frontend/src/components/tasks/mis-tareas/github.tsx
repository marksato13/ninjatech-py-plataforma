import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { getMyGitHubTasks } from "@/lib/api/projects";
import { QK } from "@/lib/query-keys";
import { groupGitHubTasksByProject, ISSUE_STATUS_HELP, issueRepository, type IssueLinkFilter } from "@/lib/github-task-families";
import { GruposGitHub } from "./grupos-github";

type Props = {
  userId: number;
  /** Filtro de estado compartido con las tareas internas. */
  estado: string;
  onEstado: (estado: string) => void;
};

/** Issues de GitHub asignados a la persona, con sus filtros propios. */
export function IssuesGitHub({ userId, estado, onEstado }: Props) {
  const refreshIssues = useRef<HTMLButtonElement>(null);
  const [linkFilter, setLinkFilter] = useState<IssueLinkFilter>("all");
  const [projectFilter, setProjectFilter] = useState<number | null>(null);
  const [repositoryFilter, setRepositoryFilter] = useState<number | null>(null);
  const github = useQuery({
    queryKey: QK.myGitHubTasks(userId),
    queryFn: getMyGitHubTasks,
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
    () => groupGitHubTasksByProject(github.data?.issues ?? [], estado, repositoryFilter, linkFilter, projectFilter),
    [github.data, estado, repositoryFilter, linkFilter, projectFilter],
  );
  const partial = Boolean(github.data?.unavailable_repositories);
  const totalIssues = groups.reduce((count, group) => count + group.items.length, 0);

  return (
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
      {github.isSuccess && (repositories.size > 0 || estado === "in_progress") && (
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
            {estado && github.data.issues.length > 0 && <button type="button" className="button" onClick={() => {
              onEstado("");
              refreshIssues.current?.focus();
            }}>Ver todos los estados</button>}
          </div>
        )}
      </div>
      {!github.isError && totalIssues > 0 && <GruposGitHub grupos={groups} parcial={partial} />}
    </article>
  );
}
