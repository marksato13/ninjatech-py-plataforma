import { CheckCircle2, ExternalLink, Flag, MessageSquare } from "lucide-react";

import type { Avance } from "@/lib/api/tracking";

import { activityTime } from "./tiempo";

export function UpdateTimeline({ updates, now }: { updates: Avance[]; now: number }) {
  return (
    <section className="tracking-section">
      <h3>Historial de avances</h3>
      {updates.length === 0 ? (
        <p className="muted-small">Todavía no hay avances registrados.</p>
      ) : (
        <ol className="tracking-timeline" role="list">
          {updates.map((update) => {
            const Icon = update.kind === "phase_change" || update.kind === "milestone"
              ? Flag : update.kind === "task_done" ? CheckCircle2 : MessageSquare;
            return (
              <li key={update.id}>
                <span className="tracking-node" aria-hidden="true"><Icon size={14} aria-hidden="true" /></span>
                <div className="tracking-inline">
                  <strong>{update.title}</strong>
                  {update.kind === "milestone" && <span className="badge badge-active">Hito</span>}
                  {!update.visible_to_client && <span className="badge badge-pending">Interna</span>}
                </div>
                <p className="muted-small">
                  <time dateTime={update.created_at}>{activityTime(update.created_at, now)}</time>
                  {update.author && ` · ${update.author}`}
                </p>
                {update.body && <p>{update.body}</p>}
                {update.link_url && (
                  <div>
                    <a className="button button-ghost" href={update.link_url} target="_blank" rel="noopener noreferrer"
                      aria-label={`Abrir enlace de ${update.title} (nueva pestaña)`}>
                      <ExternalLink size={14} aria-hidden="true" /> Abrir enlace
                    </a>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
