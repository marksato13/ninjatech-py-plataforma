import { useMutation } from "@tanstack/react-query";
import { Flag } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Modal } from "@/components/ui/modal";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { cambiarFase, type FaseClave, type VistaSeguimiento } from "@/lib/api/tracking";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

import { trackingMutation, useTrackingCache, useTrackingSaving } from "./cache";

export function ChangePhase({ view, planPending, planApproved }: {
  view: VistaSeguimiento; planPending: boolean; planApproved: boolean;
}) {
  const { cache, saveView } = useTrackingCache(view.id);
  const saving = useTrackingSaving(view.id);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<string>(view.phase);
  const [note, setNote] = useState("");
  const allowed = !planPending && !planApproved;
  const valid = allowed && phase !== view.phase && view.phases.some((option) => option.key === phase);

  const change = useMutation({
    mutationKey: trackingMutation(view.id),
    mutationFn: () => cambiarFase(view.id, phase as FaseClave, note),
    onSuccess: async (updated) => {
      await saveView(updated);
      setOpen(false);
      setNote("");
      notifySuccess("Etapa actualizada", updated.has_client ? "El cliente ya la ve en el recorrido." : undefined);
    },
    onError: async (error) => {
      notifyError("No se pudo cambiar la etapa", error.message);
      if (error instanceof ApiError && error.status === 409) {
        await Promise.all([
          cache.invalidateQueries({ queryKey: QK.projectPlan(view.id) }),
          cache.invalidateQueries({ queryKey: QK.tracking(view.id) }),
        ]);
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid && !saving) change.mutate();
  }

  return (
    <>
      {!planApproved && (
        <button className="button button-ghost" type="button" aria-haspopup="dialog"
          disabled={!allowed || view.phases.length === 0}
          onClick={() => {
            if (!change.isPending) setPhase(view.phase);
            setOpen(true);
          }}>
          <Flag size={16} aria-hidden="true" /> Cambiar etapa
        </button>
      )}
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Cambiar etapa">
        <form className="tracking-form" onSubmit={submit}>
          <label className="tracking-field">
            Etapa
            <select className="input" value={phase} autoFocus onChange={(event) => setPhase(event.target.value)}>
              {!view.phases.some((option) => option.key === phase) && <option value={phase} disabled>Elige una etapa</option>}
              {view.phases.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
          </label>
          <label className="tracking-field">
            Mensaje para el cliente (opcional)
            <textarea className="input" rows={2} maxLength={1000} value={note}
              onChange={(event) => setNote(event.target.value)} />
          </label>
          {planApproved && <p className="muted-small">La etapa ahora se gestiona desde la pestaña Plan.</p>}
          <div className="tracking-form-actions">
            <button className="button button-ghost" type="button" onClick={() => setOpen(false)}>Cerrar</button>
            <button className="button button-primary" type="submit" disabled={!valid || saving}>
              {change.isPending ? "Cambiando etapa…" : "Cambiar etapa"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
