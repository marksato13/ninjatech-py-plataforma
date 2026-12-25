import { Eye, EyeOff, Radio } from "lucide-react";

import type { VistaSeguimiento } from "@/lib/api/tracking";

import { ProgressRing } from "./etapas";
import { activityTime, dayLabel } from "./tiempo";

export function ProjectSummary({ view, now, linked, unknown, canManage, preview, onPreview }: {
  view: VistaSeguimiento; now: number; linked: boolean; unknown: boolean;
  canManage: boolean; preview: boolean; onPreview: () => void;
}) {
  const currentPhase = view.phases.find((phase) => phase.state === "current")
    ?? view.phases.find((phase) => phase.key === view.phase);
  return (
    <section id="centro-resumen" tabIndex={-1} className="tracking-summary scroll-mt-24">
      <div className="tracking-summary-text">
        <div className="tracking-inline">
          <span>{view.line === "dev" ? "Desarrollo" : "Infraestructura"}</span>
          {view.paused && <span className="badge badge-pending">En pausa</span>}
          {view.status === "completed" && <span className="badge badge-archived">Completado</span>}
        </div>
        <h2>{view.name}</h2>
        <p>Etapa actual <strong>{currentPhase?.label ?? "Sin definir"}</strong></p>
        <p className="tracking-inline muted-small">
          <Radio size={14} aria-hidden="true" />
          {view.last_activity_at ? (
            <span>Última actividad <time dateTime={view.last_activity_at}>{activityTime(view.last_activity_at, now)}</time></span>
          ) : "Aún no hay actividad"}
        </p>
        {view.description && <p className="muted-small">{view.description}</p>}
      </div>
      <div className="tracking-summary-side">
        <div className="tracking-total">
          {!unknown && <ProgressRing value={view.progress_percent} />}
          <div>
            <strong>Avance total</strong>
            <p className="muted-small">{linked && !view.tasks_total
              ? "Sin tareas internas" : `${view.tasks_done}/${view.tasks_total} tareas terminadas`}</p>
            {(view.start_date || view.end_date) && (
              <p className="muted-small">{dayLabel(view.start_date, "Sin inicio")} · {dayLabel(view.end_date, "Sin fecha de cierre")}</p>
            )}
          </div>
        </div>
        {canManage && (
          <button className="button button-ghost" type="button"
            onClick={onPreview}>
            {preview ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            {preview ? "Volver al centro de mando" : "Ver como lo ve el cliente"}
          </button>
        )}
      </div>
    </section>
  );
}
