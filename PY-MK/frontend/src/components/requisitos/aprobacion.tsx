import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRequirementApproval, saveRequirementApproval, type RequirementApprovalSelection } from "@/lib/api/requisitos";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import s from "./requisitos.module.css";

/** Solo equipo con permiso de envío: qué etapa exige aprobación y quién responde por el cliente. */
export function ApprovalSettings({ projectId }: { projectId: number }) {
  const cache = useQueryClient();
  const queryKey = QK.requirementApproval(projectId);
  const config = useQuery({ queryKey, queryFn: ({ signal }) => getRequirementApproval(projectId, signal) });
  const [selection, setSelection] = useState<RequirementApprovalSelection | null>(null);
  const save = useMutation({
    mutationFn: (input: RequirementApprovalSelection) => saveRequirementApproval(projectId, input),
    onSuccess: async (updated) => {
      await cache.cancelQueries({ queryKey });
      cache.setQueryData(queryKey, updated);
      setSelection(null);
      await Promise.all([
        cache.invalidateQueries({ queryKey }),
        cache.invalidateQueries({ queryKey: QK.levantamiento(projectId) }),
        cache.invalidateQueries({ queryKey: QK.projectPlan(projectId) }),
        cache.invalidateQueries({ queryKey: QK.tracking(projectId) }),
      ]);
      notifySuccess("Aprobación de requisitos configurada");
    },
    onError: (error) => notifyError("No se pudo guardar la configuración", error.message),
  });

  const current = config.data;
  const draft = selection ?? current;
  const changed = current && draft && (current.phase !== draft.phase || current.representative_id !== draft.representative_id);

  async function submit() {
    if (!current || !draft || !changed || save.isPending || config.isError) return;
    if (current.phase !== null && draft.phase === null) {
      const confirmed = await confirmAction({
        title: "¿Desactivar la aprobación obligatoria?",
        text: "La etapa dejará de exigir la aprobación de requisitos en el portal.",
        confirmText: "Desactivar",
      });
      if (!confirmed) return;
    } else if (current.representative_id !== null && current.representative_id !== draft.representative_id) {
      const confirmed = await confirmAction({
        title: "¿Cambiar el representante del cliente?",
        text: "La cuenta anterior dejará de poder responder a la versión enviada.",
        confirmText: "Cambiar representante",
      });
      if (!confirmed) return;
    }
    save.mutate({ phase: draft.phase, representative_id: draft.representative_id });
  }

  return (
    <section className="grid min-w-0 gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3">
      <h4 className="m-0 font-semibold">Aprobación de requisitos en el portal</h4>
      {config.isPending && <p className="muted-small m-0" role="status">Cargando configuración…</p>}
      {config.isError && (
        <div className="grid justify-items-start gap-2">
          <p className="form-error m-0" role="alert">No se pudo cargar la configuración de aprobación.</p>
          <button className="button button-secondary" type="button" disabled={config.isFetching}
            onClick={() => void config.refetch()}>Reintentar</button>
        </div>
      )}
      {!config.isError && current && draft && (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <fieldset className="grid min-w-0 gap-3" disabled={save.isPending}>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className={s.campo}>
                <span>Etapa que requiere aprobación</span>
                <select value={draft.phase ?? ""} onChange={(event) => {
                  const phase = event.target.value || null;
                  setSelection({ phase, representative_id: phase ? draft.representative_id : null });
                }}>
                  <option value="">Sin aprobación obligatoria</option>
                  {draft.phase !== null && !current.phases.some(({ key }) => key === draft.phase) &&
                    <option value={draft.phase} disabled>Etapa anterior no disponible</option>}
                  {current.phases.map((phase) => <option key={phase.key} value={phase.key}>{phase.label}</option>)}
                </select>
              </label>
              <label className={s.campo}>
                <span>Representante del cliente</span>
                <select value={draft.representative_id ?? ""} disabled={draft.phase === null} onChange={(event) => {
                  const value = event.target.value;
                  setSelection({ phase: draft.phase, representative_id: value === "" ? null : Number(value) });
                }}>
                  <option value="">Sin representante designado</option>
                  {draft.representative_id !== null && !current.candidates.some(({ id }) => id === draft.representative_id) &&
                    <option value={draft.representative_id} disabled>Cuenta anterior no disponible</option>}
                  {current.candidates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
            </div>
            {!current.phases.length && <p className="muted-small m-0">No hay etapas disponibles para exigir aprobación.</p>}
            {!current.candidates.length && <p className="muted-small m-0">No hay cuentas del cliente disponibles.</p>}
            <div className="panel-actions">
              <button className="button button-secondary" type="submit" disabled={!changed}>
                {save.isPending ? "Guardando…" : "Guardar configuración"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
