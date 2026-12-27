import { type Dispatch, type SetStateAction, useState } from "react";
import { Plus } from "lucide-react";

import { createReviewRecommendation, type DashboardUser, type ReviewRecommendationItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { diaDeLima } from "@/components/ordenes/etiquetas";
import { getRecommendationStatusLabel } from "@/lib/labels";
import { getStatusBadgeClass } from "@/lib/role-utils";

export const EMPTY_RECOMMENDATION = { recommendation: "", owner_user_id: "", due_date: "" };

type Props = {
  reviewId: number;
  items: ReviewRecommendationItem[];
  users: DashboardUser[];
  canEdit: boolean;
  userName: (userId?: number | null) => string;
  draft: typeof EMPTY_RECOMMENDATION;
  setDraft: Dispatch<SetStateAction<typeof EMPTY_RECOMMENDATION>>;
  onAdded: (item: ReviewRecommendationItem) => void;
};

function isOverdue({ due_date, status }: ReviewRecommendationItem) {
  if (!due_date || status === "completed" || status === "cancelled") return false;
  return due_date.slice(0, 10) < diaDeLima();
}

export function ReviewRecommendations({ reviewId, items, users, canEdit, userName, draft, setDraft, onAdded }: Props) {
  const [adding, setAdding] = useState(false);

  async function add() {
    if (!draft.recommendation) return;
    setAdding(true);
    try {
      onAdded(await createReviewRecommendation(reviewId, {
        recommendation: draft.recommendation,
        owner_user_id: draft.owner_user_id ? Number(draft.owner_user_id) : null,
        due_date: draft.due_date || null,
      }));
      setDraft(EMPTY_RECOMMENDATION);
      notifySuccess("Recomendación agregada");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAdding(false);
    }
  }

  return (
    <article className="panel">
      <div className="panel-head"><div><p className="eyebrow">Remediación</p><h3>Recomendaciones</h3></div></div>

      {canEdit && (
        <div className="campos-linea">
          <label className="form-field !min-w-0 !flex-[1_1_240px]">Recomendación
            <input value={draft.recommendation} onChange={(e) => setDraft((r) => ({ ...r, recommendation: e.target.value }))} />
          </label>
          <label className="form-field !min-w-0 !max-w-full !flex-[1_1_160px]">Responsable
            <select value={draft.owner_user_id} onChange={(e) => setDraft((r) => ({ ...r, owner_user_id: e.target.value }))}>
              <option value="">Sin responsable</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </label>
          <label className="form-field">Fecha límite
            <input type="date" value={draft.due_date} onChange={(e) => setDraft((r) => ({ ...r, due_date: e.target.value }))} />
          </label>
          <button className="button button-primary button-sm" type="button" onClick={add} disabled={adding || !draft.recommendation}>
            <Plus size={14} /> Agregar
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="empty-state">Sin recomendaciones.{canEdit && " Agrega acciones de remediación."}</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head table-row-wide">
            <span>Recomendación</span><span>Responsable</span><span>Fecha límite</span><span>Estado</span>
          </div>
          {items.map((item) => (
            <div className="table-row table-row-wide" key={item.id}>
              <span className="text-[0.85rem]">{item.recommendation}</span>
              <span className="text-[0.82rem] text-[var(--muted)]">{userName(item.owner_user_id)}</span>
              <span className={`text-[0.82rem] ${isOverdue(item) ? "text-[var(--danger)]" : "text-[var(--muted)]"}`}>
                {item.due_date?.slice(0, 10) || "—"}
              </span>
              <span><span className={`badge ${getStatusBadgeClass(item.status)}`}>{getRecommendationStatusLabel(item.status)}</span></span>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
