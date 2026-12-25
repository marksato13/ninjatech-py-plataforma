import { getGitHubProgress, type GitHubProgress, type PhaseSyncResult, type VistaSeguimiento } from "@/lib/api/tracking";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

import { activityTime } from "./tiempo";

export const githubProgressKey = (id: number, userId?: number) => [...QK.trackingPhases(id), "github", userId] as const;

class IncompleteGitHubRead extends Error {}

export async function readGitHubProgress(id: number, signal: AbortSignal) {
  const result = await getGitHubProgress(id, signal);
  const total = result.repositories.length;
  const read = result.repositories.filter((repo) => repo.status === "ok").length;
  // Un error de consulta deja en caché la última lectura completa.
  if (!read || read < total) {
    throw new IncompleteGitHubRead(read
      ? `Lectura parcial de GitHub (${read} de ${total} repositorios).`
      : "No se pudo leer ningún repositorio de GitHub.");
  }
  return result;
}

export function projectProgress(view: VistaSeguimiento, github?: GitHubProgress) {
  if (!github) return view;
  let changed = false;
  const phases = view.phases.map((phase) => {
    const current = github.github_phases[phase.key];
    if (!current || phase.source === "manual") return phase;
    changed = true;
    return { ...phase, source: "repo" as const, percent: current.percent };
  });
  const weight = phases.reduce((sum, phase) => sum + (phase.weight ?? 1), 0);
  if (!changed || !weight) return view;
  const mean = phases.reduce((sum, phase) => sum + (phase.percent ?? 0) * (phase.weight ?? 1), 0) / weight;
  // El backend redondea los empates al entero par.
  const rounded = mean % 1 === 0.5 ? 2 * Math.round(mean / 2) : Math.round(mean);
  return { ...view, phases, progress_percent: rounded };
}

export function githubStatus(error: Error | null, data: GitHubProgress | undefined, updatedAt: number, now: number) {
  if (error) {
    let reason = "No se pudo actualizar el avance de GitHub.";
    if (error instanceof IncompleteGitHubRead) reason = error.message;
    if (error instanceof ApiError && error.status === 503) reason = "La aplicación de GitHub no está configurada.";
    return reason + (data ? " Se muestra la última lectura completa." : " Se muestra el seguimiento guardado.");
  }
  if (!data) return "Esperando conexión con GitHub…";
  if (!Object.keys(data.github_phases).length) {
    if (data.repositories.length > 0 && data.repositories.every((repo) => repo.milestones === 0)) {
      return "GitHub no devolvió hitos. Para calcular el avance, vincula un hito a una etapa y asígnale issues.";
    }
    return "No hay hitos con issues vinculados a estas etapas. Revisa los nombres de los hitos y sus issues.";
  }
  const time = new Date(updatedAt).toISOString();
  return <>GitHub actualizado <time dateTime={time}>{activityTime(time, now)}</time>. Sincroniza para guardar el avance.</>;
}

export function repositoryResult({ name, status, milestones, manifest }: PhaseSyncResult["repositories"][number]) {
  if (status === "sin_app") return `${name} necesita la aplicación de GitHub. Instálala y vuelve a sincronizar.`;
  if (status === "error") return `No se pudo leer ${name}. Intenta sincronizar de nuevo.`;
  const count = milestones === 1 ? "1 hito leído" : `${milestones} hitos leídos`;
  const result = `${name} · ${count}`;
  if (manifest === false) return `${result} · sin ninjatech.json. Se buscan hitos por nombre o clave de etapa.`;
  return manifest ? `${result} · con ninjatech.json` : result;
}
