import { useIsMutating, useQueryClient } from "@tanstack/react-query";

import type { GitHubProgress, PhaseSettings, VistaSeguimiento } from "@/lib/api/tracking";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";

import { githubProgressKey } from "./github";

export const trackingMutation = (projectId: number) => ["seguimiento", projectId] as const;

/** Un guardado a la vez: cada respuesta trae la vista completa y pisaría a la otra. */
export const useTrackingSaving = (projectId: number) =>
  useIsMutating({ mutationKey: trackingMutation(projectId) }) > 0;

export function useTrackingCache(projectId: number) {
  const cache = useQueryClient();

  async function saveView(view: VistaSeguimiento) {
    const queryKey = QK.tracking(projectId);
    // Una consulta periódica que salió antes de guardar devolvería los datos anteriores.
    await cache.cancelQueries({ queryKey, exact: true });
    cache.setQueryData(queryKey, view);
  }

  async function refreshPhases(phases: PhaseSettings[], github?: GitHubProgress) {
    const phasesKey = QK.trackingPhases(projectId);
    const viewer = getStoredUser();
    await cache.cancelQueries({ queryKey: phasesKey });
    cache.setQueryData(phasesKey, phases);
    const key = githubProgressKey(projectId, viewer?.id);
    if (github?.github_phases && viewer?.id) {
      cache.setQueryData(key, github);
    } else if (!github?.github_phases) {
      // Cambiar un rótulo también cambia qué hitos le corresponden.
      void cache.invalidateQueries({ queryKey: key });
    }
    await cache.invalidateQueries({ queryKey: QK.tracking(projectId) });
  }

  return { cache, saveView, refreshPhases };
}
