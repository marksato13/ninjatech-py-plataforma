import { useMutation } from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Modal } from "@/components/ui/modal";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { publicarAvance, type VistaSeguimiento } from "@/lib/api/tracking";

import { trackingMutation, useTrackingCache, useTrackingSaving } from "./cache";

/** El borrador vive aquí y no en el diálogo: cerrar no pierde lo escrito. */
export function PostUpdate({ view }: { view: VistaSeguimiento }) {
  const { saveView } = useTrackingCache(view.id);
  const saving = useTrackingSaving(view.id);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [milestone, setMilestone] = useState(false);
  const [visible, setVisible] = useState(true);
  const valid = title.trim().length >= 3;

  const post = useMutation({
    mutationKey: trackingMutation(view.id),
    mutationFn: () => publicarAvance(view.id, {
      title, body: body || null, kind: milestone ? "milestone" : "update",
      link_url: url || null, visible_to_client: visible,
    }),
    onSuccess: async (updated) => {
      await saveView(updated);
      setOpen(false);
      setTitle("");
      setBody("");
      setUrl("");
      setMilestone(false);
      notifySuccess(visible ? "Avance publicado" : "Nota interna guardada");
    },
    onError: (error) => void notifyError("No se pudo guardar el avance", error.message),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid && !saving) post.mutate();
  }

  return (
    <>
      <button className="button button-primary" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <MessageSquare size={16} aria-hidden="true" /> Publicar avance
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Publicar avance">
        <form className="tracking-form" onSubmit={submit}>
          <label className="tracking-field">
            Título
            <input className="input" autoFocus required minLength={3} maxLength={160} value={title}
              onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="tracking-field">
            Detalle (opcional)
            <textarea className="input" rows={3} maxLength={4000} value={body}
              onChange={(event) => setBody(event.target.value)} />
          </label>
          <label className="tracking-field">
            {view.line === "dev" ? "Enlace a la demo o a las pruebas (opcional)" : "Enlace (opcional)"}
            <input className="input" type="url" maxLength={500} value={url} onChange={(event) => setUrl(event.target.value)} />
          </label>
          <div>
            <label className="tracking-check">
              <input type="checkbox" checked={milestone} onChange={(event) => setMilestone(event.target.checked)} />
              Marcar como hito
            </label>
            <label className="tracking-check">
              <input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} />
              Visible para el cliente
            </label>
          </div>
          <div className="tracking-form-actions">
            <button className="button button-ghost" type="button" onClick={() => setOpen(false)}>Cerrar</button>
            <button className="button button-primary" type="submit" disabled={!valid || saving}>
              {post.isPending ? "Guardando…" : visible ? "Publicar avance" : "Guardar nota interna"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
