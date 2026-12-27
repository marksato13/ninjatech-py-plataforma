import { issueRows, type groupGitHubTasksByProject } from "@/lib/github-task-families";
import { SIN_HITO } from "./datos";
import styles from "./mis-tareas.module.css";

type Props = {
  grupos: ReturnType<typeof groupGitHubTasksByProject>;
  parcial: boolean;
};

/** Issues de GitHub agrupados por proyecto y por hito, con su avance. */
export function GruposGitHub({ grupos, parcial }: Props) {
  return (
    <div className="tareas-github">
      {grupos.map(({ projectId, projectName, milestone, items, done }) => {
        const title = milestone === SIN_HITO ? `Hito «${milestone}»` : milestone ?? SIN_HITO;
        return (
          <section className="tareas-grupo" key={JSON.stringify([projectId, milestone])}>
            <h4 className="tarea-proyecto"><span>#{projectId}</span> {projectName}</h4>
            <header>
              <p className={`eyebrow ${styles.hito}`}>{title}</p>
              <span className="muted-small">{done} de {items.length} {items.length === 1 ? "cerrado" : "cerrados"}{parcial ? " · Parcial" : ""}</span>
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
  );
}
