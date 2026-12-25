import { type Dispatch, type SetStateAction, useState } from "react";
import { Plus } from "lucide-react";

import { createChecklistItem, type ReviewChecklistItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";

// ChecklistResult (app/db/models/enums.py)
const RESULT_LABEL: Record<string, string> = { ok: "Cumple", fail: "No cumple", na: "No aplica" };

export const EMPTY_CHECK = { criteria: "", result: "", notes: "" };

type Props = {
  reviewId: number;
  items: ReviewChecklistItem[];
  canEdit: boolean;
  draft: typeof EMPTY_CHECK;
  setDraft: Dispatch<SetStateAction<typeof EMPTY_CHECK>>;
  onAdded: (item: ReviewChecklistItem) => void;
};

export function ReviewChecklist({ reviewId, items, canEdit, draft, setDraft, onAdded }: Props) {
  const [adding, setAdding] = useState(false);

  async function add() {
    if (!draft.criteria.trim()) return;
    setAdding(true);
    try {
      onAdded(await createChecklistItem(reviewId, {
        criteria: draft.criteria.trim(),
        result: draft.result || null,
        notes: draft.notes.trim() || null,
      }));
      setDraft(EMPTY_CHECK);
      notifySuccess("Criterio agregado");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAdding(false);
    }
  }

  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Control</p><h3>Checklist de revisión</h3></div>
      </div>
      {canEdit && (
        <div className="entity-form !mb-3">
          <input aria-label="Criterio" placeholder="Criterio de evaluación" value={draft.criteria} onChange={(e) => setDraft((c) => ({ ...c, criteria: e.target.value }))} />
          <select aria-label="Resultado" value={draft.result} onChange={(e) => setDraft((c) => ({ ...c, result: e.target.value }))}>
            <option value="">Sin resultado</option>
            {Object.entries(RESULT_LABEL).map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
          </select>
          <input aria-label="Notas" placeholder="Observaciones (opcional)" value={draft.notes} onChange={(e) => setDraft((c) => ({ ...c, notes: e.target.value }))} />
          <button className="button button-primary" type="button" onClick={add} disabled={adding || !draft.criteria.trim()}>
            <Plus size={14} /> {adding ? "Agregando..." : "Agregar criterio"}
          </button>
          <p className="form-status">Un criterio agregado no se puede editar: registra el resultado al agregarlo.</p>
        </div>
      )}
      {items.length === 0 ? (
        <div className="empty-state">Sin criterios en el checklist.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head !grid-cols-[minmax(0,1.4fr)_140px_minmax(0,1fr)] max-[760px]:!hidden">
            <span>Criterio</span><span>Resultado</span><span>Notas</span>
          </div>
          {items.map((item) => (
            <div className="table-row items-center !grid-cols-[minmax(0,1.4fr)_140px_minmax(0,1fr)] max-[760px]:!grid-cols-[minmax(0,1fr)]" key={item.id}>
              <span>{item.criteria}</span>
              <span>{item.result ? RESULT_LABEL[item.result] ?? item.result : "Sin resultado"}</span>
              <span className="muted-small">{item.notes || "—"}</span>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
