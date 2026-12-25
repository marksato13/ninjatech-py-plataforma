import { Activity, Circle, Users } from "lucide-react";

import type { VistaSeguimiento } from "@/lib/api/tracking";
import { upcomingTasks } from "@/lib/upcoming-tasks";

/** Qué se hace ahora, qué sigue y quién trabaja en el proyecto. */
export function CurrentWork({ view }: { view: VistaSeguimiento }) {
  const upcoming = upcomingTasks(view);
  return (
    <div className="tracking-work">
      <section className="tracking-section">
        <h3>Ahora</h3>
        {view.now.length === 0 ? (
          <p className="muted-small">No hay tareas en curso.</p>
        ) : (
          <ul className="tracking-list" role="list">
            {view.now.map((task) => (
              <li key={task.task_id}>
                <Activity size={17} aria-hidden="true" />
                <div>
                  <small className="block tabular-nums text-[var(--muted)]">Tarea #{task.task_id}</small>
                  <strong>{task.title}</strong>
                  <p className="muted-small">{task.person}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="tracking-section">
        <h3>Lo próximo</h3>
        {upcoming.length === 0 ? (
          <p className="muted-small">No hay próximas tareas programadas.</p>
        ) : (
          <ol className="tracking-list" role="list">
            {upcoming.map((task, index) => (
              <li key={task.task_id ?? `legacy-${index}`}>
                <Circle size={14} aria-hidden="true" />
                <div>
                  {task.task_id !== null && (
                    <small className="block tabular-nums text-[var(--muted)]">Tarea #{task.task_id}</small>
                  )}
                  <strong>{task.title}</strong>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="tracking-section">
        <h3>Personas asignadas</h3>
        {view.team.length === 0 ? (
          <p className="muted-small">Todavía no hay personas asignadas.</p>
        ) : (
          <ul className="tracking-list" role="list">
            {view.team.map((person, index) => (
              <li key={`${index}-${person.name}`}>
                <Users size={17} aria-hidden="true" />
                <div>
                  <strong>{person.name}</strong>
                  <p className="muted-small">{person.role ?? "Equipo"} · {person.done_tasks} hechas, {person.open_tasks} abiertas</p>
                  {person.working_now && <span className="badge badge-active">Trabajando ahora</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
