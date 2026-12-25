import { type Dispatch, type SetStateAction, useState } from "react";
import { Plus } from "lucide-react";

import { createReviewAttachment, type ReviewAttachmentItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";

export const EMPTY_ATTACHMENT = { file_url: "", filename: "" };

type Props = {
  reviewId: number;
  items: ReviewAttachmentItem[];
  canEdit: boolean;
  draft: typeof EMPTY_ATTACHMENT;
  setDraft: Dispatch<SetStateAction<typeof EMPTY_ATTACHMENT>>;
  onAdded: (item: ReviewAttachmentItem) => void;
};

export function ReviewAttachments({ reviewId, items, canEdit, draft, setDraft, onAdded }: Props) {
  const [adding, setAdding] = useState(false);

  async function add() {
    if (!draft.file_url || !draft.filename) return;
    setAdding(true);
    try {
      onAdded(await createReviewAttachment(reviewId, draft));
      setDraft(EMPTY_ATTACHMENT);
      notifySuccess("Evidencia agregada");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAdding(false);
    }
  }

  return (
    <article className="panel">
      <div className="panel-head"><div><p className="eyebrow">Evidencia</p><h3>Archivos adjuntos</h3></div></div>

      {canEdit && (
        <div className="campos-linea">
          <input value={draft.filename} onChange={(e) => setDraft((a) => ({ ...a, filename: e.target.value }))} placeholder="Nombre del archivo" aria-label="Nombre del archivo" className="!min-w-0 !flex-[1_1_180px]" />
          <input value={draft.file_url} onChange={(e) => setDraft((a) => ({ ...a, file_url: e.target.value }))} placeholder="URL (https://...)" aria-label="URL del archivo" className="!min-w-0 !flex-[1_1_240px]" />
          <button className="button button-primary button-sm" type="button" onClick={add} disabled={adding || !draft.file_url || !draft.filename}>
            <Plus size={14} /> Agregar
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="empty-state">Sin evidencia adjunta.{canEdit && " Agrega URLs de archivos o capturas."}</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head table-row-wide"><span>Archivo</span><span>URL</span><span>Fecha</span><span>Acción</span></div>
          {items.map((item) => (
            <div className="table-row table-row-wide" key={item.id}>
              <span className="font-medium">{item.filename}</span>
              <span className="break-all text-[0.82rem] text-[var(--muted)]">{item.file_url}</span>
              <span className="text-[0.78rem] text-[var(--muted)]">{item.uploaded_at?.slice(0, 10)}</span>
              <span><a className="button button-ghost button-sm" href={item.file_url} target="_blank" rel="noreferrer">Abrir</a></span>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
