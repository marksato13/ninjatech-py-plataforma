import type { ReactNode } from "react";

import type { DashboardUser, SecurityReviewDetail } from "@/lib/api";
import { getReviewStatusLabel } from "@/lib/labels";

type Props = {
  review: SecurityReviewDetail;
  users: DashboardUser[];
  canEdit: boolean;
  saving: boolean;
  userName: (userId?: number | null) => string;
  onChange: (review: SecurityReviewDetail) => void;
  onSave: () => void;
};

function Campo({ id, etiqueta, children }: { id: string; etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="!text-[0.78rem] !text-[var(--muted)]">{etiqueta}</label>
      {children}
    </div>
  );
}

export function ReviewInfo({ review, users, canEdit, saving, userName, onChange, onSave }: Props) {
  return (
    <article className="panel">
      <div className="panel-head"><div><p className="eyebrow">Detalles</p><h3>Información general</h3></div></div>
      <div className="entity-form">
        <Campo id="rev-estado" etiqueta="Estado">
          <select id="rev-estado" disabled={!canEdit} value={review.status} onChange={(e) => onChange({ ...review, status: e.target.value })}>
            {["scheduled", "in_progress", "closed"].map((s) => <option key={s} value={s}>{getReviewStatusLabel(s)}</option>)}
          </select>
        </Campo>
        <Campo id="rev-revisor" etiqueta="Revisor">
          <select id="rev-revisor" disabled={!canEdit} value={review.reviewer_user_id || ""} onChange={(e) => onChange({ ...review, reviewer_user_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Sin asignar</option>
            {review.reviewer_user_id && !users.some((u) => u.id === review.reviewer_user_id) ? (
              <option value={review.reviewer_user_id}>{userName(review.reviewer_user_id)}</option>
            ) : null}
            {users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </select>
        </Campo>
        <Campo id="rev-fecha-programada" etiqueta="Fecha programada">
          <input id="rev-fecha-programada" disabled={!canEdit} type="datetime-local" value={review.scheduled_at?.slice(0, 16) || ""} onChange={(e) => onChange({ ...review, scheduled_at: e.target.value || null })} />
        </Campo>
        <Campo id="rev-fecha-ejecutada" etiqueta="Fecha ejecutada">
          <input id="rev-fecha-ejecutada" disabled={!canEdit} type="datetime-local" value={review.executed_at?.slice(0, 16) || ""} onChange={(e) => onChange({ ...review, executed_at: e.target.value || null })} />
        </Campo>
        <Campo id="rev-notas" etiqueta="Notas">
          <textarea id="rev-notas" disabled={!canEdit} value={review.notes || ""} onChange={(e) => onChange({ ...review, notes: e.target.value })} rows={3} placeholder="Observaciones generales de la revisión..." />
        </Campo>
        {canEdit && (
          <button className="button button-primary" type="button" onClick={onSave} disabled={saving}>
            {saving ? "Guardando..." : "Guardar cambios"}
          </button>
        )}
      </div>
    </article>
  );
}
