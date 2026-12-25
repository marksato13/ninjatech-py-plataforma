import { Activity, CheckCircle2, Circle, Github } from "lucide-react";

import type { EstadoFase, GitHubProgress, VistaSeguimiento } from "@/lib/api/tracking";
import { phaseProgress } from "@/lib/phase-progress";

const PHASE_STATUS = {
  done: { label: "Hecha", Icon: CheckCircle2 },
  current: { label: "Actual", Icon: Activity },
  todo: { label: "Pendiente", Icon: Circle },
} satisfies Record<EstadoFase, { label: string; Icon: typeof Circle }>;

export function ProgressRing({ value }: { value: number }) {
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg width="76" height="76" viewBox="0 0 96 96" role="img" aria-label={`Avance total: ${value}%`}>
      <circle cx="48" cy="48" r={radius} fill="none" stroke="var(--line)" strokeWidth="9" />
      {value > 0 && (
        <circle
          cx="48" cy="48" r={radius} fill="none" stroke="var(--primary)" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${(value / 100) * circumference} ${circumference}`} transform="rotate(-90 48 48)"
        />
      )}
      <text x="48" y="54" textAnchor="middle" fontSize="20" fontWeight="800" fill="var(--text)">{value}%</text>
    </svg>
  );
}

export function PhasePath({ phases, github, linked }: {
  phases: VistaSeguimiento["phases"]; github?: GitHubProgress; linked: boolean;
}) {
  return (
    <section className="tracking-section">
      <h3>Recorrido de etapas</h3>
      {phases.length === 0 ? (
        <p className="muted-small">Todavía no se han definido etapas.</p>
      ) : (
        <ol className="tracking-stages" aria-label="Etapas del proyecto" role="list" tabIndex={0}>
          {phases.map((phase) => {
            const { label, Icon } = PHASE_STATUS[phase.state];
            const counts = phase.source === "repo" ? github?.github_phases[phase.key] : undefined;
            const percent = linked && phase.source === "linea" && !phase.tasks_total && !phase.percent
              ? null : phaseProgress(phase);
            return (
              <li key={phase.key} className="tracking-stage" data-state={phase.state}
                aria-current={phase.state === "current" ? "step" : undefined}>
                <span className="tracking-inline muted-small"><Icon size={16} aria-hidden="true" /> {label}</span>
                <strong>{phase.label}</strong>
                {phase.description && <p className="muted-small">{phase.description}</p>}
                {phase.source === "repo" && (
                  <span className="tag"><Github size={12} aria-hidden="true" /> {linked && !counts ? "GitHub · guardado" : "Desde GitHub"}</span>
                )}
                {counts && <span className="muted-small">{counts.closed} de {counts.total} issues cerrados</span>}
                {linked && phase.source === "manual" && <span className="tag">Avance manual</span>}
                <div className="tracking-stage-progress">
                  <span>{percent === null ? "Sin tareas" : `${percent}%`}</span>
                  <div className="tracking-meter" aria-hidden="true">
                    <span style={{ width: `${percent ?? 0}%` }} />
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
