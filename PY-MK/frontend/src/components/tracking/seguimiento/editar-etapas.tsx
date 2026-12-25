import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { Modal } from "@/components/ui/modal";
import { confirmAction, notifySuccess } from "@/lib/alerts";
import {
  getPhaseSettings, savePhaseSettings, type PhaseInput, type PhaseSettings, type VistaSeguimiento,
} from "@/lib/api/tracking";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { phaseSettingsSchema } from "@/lib/validation";

import { trackingMutation, useTrackingCache, useTrackingSaving } from "./cache";
import { activityTime } from "./tiempo";

function PhaseSettingsForm({ view, phases, now, saving, onSave, onDirty, onClose }: {
  view: VistaSeguimiento; phases: PhaseSettings[]; now: number; saving: boolean;
  onSave: (phases: PhaseInput[]) => Promise<PhaseSettings[]>; onDirty: (dirty: boolean) => void; onClose: () => void;
}) {
  const cache = useQueryClient();
  const formId = useId();
  const { register, handleSubmit, setError, clearErrors, formState: { errors, isSubmitting, isDirty } } = useForm<z.infer<typeof phaseSettingsSchema>>({
    resolver: zodResolver(phaseSettingsSchema),
    mode: "onTouched",
    defaultValues: {
      phases: phases.map(({ key, label, description, enabled, weight, percent }) => ({
        key, label, description: description ?? "", enabled, weight: String(weight), percent: percent?.toString() ?? "",
      })),
    },
  });

  useEffect(() => {
    onDirty(isDirty);
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty, onDirty]);

  const submit = handleSubmit(async ({ phases: values }) => {
    clearErrors();
    try {
      await onSave(values.map(({ description, weight, percent, ...phase }) => ({
        ...phase, description: description.trim() || null, weight: Number(weight), percent: percent === "" ? null : Number(percent),
      })));
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudieron guardar las etapas.";
      if (error instanceof ApiError && error.status === 409) {
        const queryKey = QK.tracking(view.id);
        await cache.invalidateQueries({ queryKey });
        const current = cache.getQueryData<VistaSeguimiento>(queryKey)?.phase ?? view.phase;
        const index = values.findIndex((phase) => phase.key === current && !phase.enabled);
        if (index !== -1) {
          setError(`phases.${index}.enabled`, { type: "server", message });
          return;
        }
      }
      setError("root", { type: "server", message });
    }
  });

  return (
    // isDirty llega un instante después de teclear; cerrar con Escape justo entonces perdería el cambio.
    <form className="tracking-form" autoComplete="off" noValidate onChange={() => onDirty(true)} onSubmit={submit}>
      {phases.map((phase, index) => {
        const id = `${formId}-${index}`;
        const issue = errors.phases?.[index];
        return (
          <fieldset className="tracking-form tracking-phase-fields" key={phase.key} disabled={isSubmitting}>
            <legend>{phase.default_label}</legend>
            <div className="tracking-field">
              <label htmlFor={`${id}-label`}>Nombre</label>
              <span className="muted-small" id={`${id}-default`}>Por defecto: {phase.default_label}</span>
              <input id={`${id}-label`} className="input" required minLength={2} maxLength={60} {...register(`phases.${index}.label`)}
                aria-invalid={Boolean(issue?.label)} aria-describedby={`${id}-default${issue?.label ? ` ${id}-label-error` : ""}`} />
              {issue?.label && <span className="form-error" id={`${id}-label-error`}>{issue.label.message}</span>}
            </div>
            <div className="tracking-field">
              <label htmlFor={`${id}-description`}>Descripción (opcional)</label>
              <textarea id={`${id}-description`} className="input" rows={2} maxLength={200} {...register(`phases.${index}.description`)}
                aria-invalid={Boolean(issue?.description)} aria-describedby={issue?.description ? `${id}-description-error` : undefined} />
              {issue?.description && <span className="form-error" id={`${id}-description-error`}>{issue.description.message}</span>}
            </div>
            <div>
              <label className="toggle-switch">
                <input type="checkbox" role="switch" {...register(`phases.${index}.enabled`, {
                  onChange: () => clearErrors(`phases.${index}.enabled`),
                })} aria-invalid={Boolean(issue?.enabled)} aria-describedby={issue?.enabled ? `${id}-enabled-error` : undefined} />
                <span className="toggle-track" aria-hidden="true"><span className="toggle-thumb" /></span>
                Aplica a este proyecto
              </label>
              {issue?.enabled && <p className="form-error" role="alert" id={`${id}-enabled-error`}>{issue.enabled.message}</p>}
            </div>
            <div className="tracking-phase-numbers">
              <div className="tracking-field">
                <label htmlFor={`${id}-weight`}>Peso (0–10)</label>
                <input id={`${id}-weight`} className="input" inputMode="numeric" required {...register(`phases.${index}.weight`)}
                  aria-invalid={Boolean(issue?.weight)} aria-describedby={issue?.weight ? `${id}-weight-error` : undefined} />
                {issue?.weight && <span className="form-error" id={`${id}-weight-error`}>{issue.weight.message}</span>}
              </div>
              <div className="tracking-field">
                <label htmlFor={`${id}-percent`}>Porcentaje manual (0–100 %)</label>
                <span className="muted-small" id={`${id}-automatic`}>Vacío: Automático</span>
                <input id={`${id}-percent`} className="input" inputMode="numeric" placeholder="Automático" {...register(`phases.${index}.percent`)}
                  aria-invalid={Boolean(issue?.percent)} aria-describedby={`${id}-automatic${issue?.percent ? ` ${id}-percent-error` : ""}`} />
                {issue?.percent && <span className="form-error" id={`${id}-percent-error`}>{issue.percent.message}</span>}
              </div>
            </div>
            {phase.repo_percent !== null && <p className="muted-small">
              GitHub: {phase.repo_percent}&nbsp;%{phase.repo_synced_at ? (
                <> (sincronizado <time dateTime={phase.repo_synced_at}>{activityTime(phase.repo_synced_at, now)}</time>)</>
              ) : null}
            </p>}
          </fieldset>
        );
      })}
      {errors.root?.message && <p className="form-error" role="alert">{errors.root.message}</p>}
      <div className="tracking-form-actions">
        <button className="button button-ghost" type="button" disabled={isSubmitting} onClick={onClose}>Cerrar</button>
        <button className="button button-primary" type="submit" disabled={saving || isSubmitting}>
          {isSubmitting ? "Guardando…" : "Guardar etapas"}
        </button>
      </div>
    </form>
  );
}

export function EditPhases({ view, now }: { view: VistaSeguimiento; now: number }) {
  const { refreshPhases } = useTrackingCache(view.id);
  const saving = useTrackingSaving(view.id);
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Siempre se lee al abrir: guardar sobre una copia vieja desharía lo que cambió otra persona.
  const settings = useQuery({
    queryKey: QK.trackingPhases(view.id),
    queryFn: ({ signal }) => getPhaseSettings(view.id, signal),
    enabled: open, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const save = useMutation({
    mutationKey: trackingMutation(view.id),
    mutationFn: (phases: PhaseInput[]) => savePhaseSettings(view.id, phases),
    onSuccess: async (phases) => {
      await refreshPhases(phases);
      setOpen(false);
      setDirty(false);
      notifySuccess("Etapas guardadas");
    },
  });

  async function close() {
    if (save.isPending) return;
    if (dirty && !await confirmAction({
      title: "¿Cerrar sin guardar?", text: "Se perderán los cambios de las etapas.",
      confirmText: "Cerrar sin guardar", cancelText: "Seguir editando",
    })) return;
    setOpen(false);
    setDirty(false);
  }

  return (
    <>
      <button className="button button-ghost" type="button" aria-haspopup="dialog" disabled={saving}
        onClick={() => setOpen(true)}>
        <Pencil size={16} aria-hidden="true" /> Editar etapas
      </button>
      <Modal isOpen={open} onClose={() => void close()} title="Editar etapas">
        {settings.isFetching ? <p role="status">Cargando etapas…</p> : settings.data?.length && !settings.isError ? (
          <PhaseSettingsForm view={view} phases={settings.data} now={now} saving={saving}
            onSave={save.mutateAsync} onDirty={setDirty} onClose={() => void close()} />
        ) : (
          <div className="tracking-form">
            <p className="form-error" role="alert">No se pudieron cargar las etapas.</p>
            <button className="button button-ghost" type="button" onClick={() => void settings.refetch()}>Reintentar</button>
          </div>
        )}
      </Modal>
    </>
  );
}
