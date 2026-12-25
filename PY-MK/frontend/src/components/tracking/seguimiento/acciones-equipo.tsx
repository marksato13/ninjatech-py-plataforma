import { useMutation, useQuery } from "@tanstack/react-query";
import { Github } from "lucide-react";

import { notifyError, notifySuccess, notifyWarning } from "@/lib/alerts";
import { getProjectPlan } from "@/lib/api/project-plan";
import { syncPhaseSettings, type VistaSeguimiento } from "@/lib/api/tracking";
import { type AuthUser, getStoredUser, isAdminRole } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

import { trackingMutation, useTrackingCache, useTrackingSaving } from "./cache";
import { ChangePhase } from "./cambiar-etapa";
import { EditPhases } from "./editar-etapas";
import { LinkDevices } from "./equipos";
import { repositoryResult } from "./github";
import { PostUpdate } from "./publicar-avance";

export function TeamActions({ view, now }: { view: VistaSeguimiento; now: number }) {
  const { cache, refreshPhases } = useTrackingCache(view.id);
  const saving = useTrackingSaving(view.id);
  const plan = useQuery({ queryKey: QK.projectPlan(view.id), queryFn: ({ signal }) => getProjectPlan(view.id, signal) });
  const planApproved = Boolean(plan.data?.approved);
  const canEditPhases = isAdminRole(getStoredUser()?.role ?? "");

  const sync = useMutation({
    mutationKey: trackingMutation(view.id),
    mutationFn: () => syncPhaseSettings(view.id),
    onMutate: () => cache.getQueryData<AuthUser>(QK.me())?.id,
    onSuccess: async ({ phases, repositories, github_phases }, _variables, userId) => {
      const read = repositories.filter((repo) => repo.status === "ok").length;
      const results = repositories.map(repositoryResult).join(" · ");
      if (!read) {
        notifyError("No se leyó ningún repositorio de GitHub", results || "Vincula un repositorio al proyecto y vuelve a sincronizar.");
        return;
      }
      if (read < repositories.length) {
        notifyWarning(`Lectura parcial de GitHub (${read} de ${repositories.length})`, `Se conserva el avance anterior. ${results}`);
        return;
      }
      // Mis tareas y el Centro de mando comparten esta consulta personal.
      // Si el panel está cerrado, se leerá al abrirlo y no durante la sincronización.
      const sameUser = userId && userId === cache.getQueryData<AuthUser>(QK.me())?.id;
      await Promise.all([
        refreshPhases(phases, { repositories, github_phases }),
        sameUser && cache.invalidateQueries({
          queryKey: QK.myGitHubTasks(userId), exact: true, refetchType: "active",
        }),
        sameUser && cache.invalidateQueries({
          queryKey: QK.teamGitHubTasks(view.id, userId), exact: true, refetchType: "active",
        }),
      ]);
      notifySuccess("Sincronización con GitHub completada", results);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 503) {
        return notifyError("La GitHub App no está configurada en el servidor");
      }
      return notifyError("No se pudo sincronizar con GitHub", "Verifica los repositorios vinculados al proyecto e inténtalo de nuevo.");
    },
  });

  return (
    <section className="tracking-section tracking-actions">
      <h3>Acciones del equipo</h3>
      <div className="tracking-action-buttons">
        <PostUpdate view={view} />
        <ChangePhase view={view} planPending={plan.isPending} planApproved={planApproved} />
        {canEditPhases && <>
          <EditPhases view={view} now={now} />
          <button className="button button-ghost" type="button" disabled={saving} onClick={() => sync.mutate()}>
            <Github size={16} aria-hidden="true" />
            <span aria-live="polite">{sync.isPending ? "Sincronizando con GitHub…" : "Sincronizar con GitHub"}</span>
          </button>
        </>}
      </div>
      {canEditPhases && sync.data && (
        <details>
          <summary>Resultado de la última lectura de GitHub</summary>
          {!sync.data.repositories.length && <p>No se encontraron repositorios.</p>}
          {sync.data.repositories.some((repo) => repo.status !== "ok") && (
            <p>Se conserva el avance anterior hasta que se puedan leer todos los repositorios.</p>
          )}
          <ul>
            {sync.data.repositories.map((repo, index) => (
              <li key={index}>{repositoryResult(repo)}</li>
            ))}
          </ul>
        </details>
      )}
      {planApproved && <p className="muted-small">Para cambiar de etapa, cierra o reabre pasos en la pestaña Plan.</p>}
      {view.candidate_devices !== null && <LinkDevices view={view} candidates={view.candidate_devices} />}
    </section>
  );
}
