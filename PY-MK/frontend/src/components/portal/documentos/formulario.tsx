import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { createProjectDoc, updateProjectDoc, type DocTypeItem, type ProjectDocItem, type ProjectItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { ExpirationField } from "@/components/docs/document-validity";
import type { BorradorDocumento, PortalDocumentsData } from "./datos";

type Props = {
  abierto: boolean;
  doc: ProjectDocItem | null;
  borrador: BorradorDocumento;
  onCambio: (cambio: Partial<BorradorDocumento>) => void;
  proyectos: ProjectItem[];
  tipos: DocTypeItem[];
  /** Cierra sin descartar lo escrito: el borrador vive en la página. */
  onCerrar: () => void;
  /** Cierra y descarta el borrador, tras guardar o al cancelar. */
  onTerminar: () => void;
};

export function FormularioDocumento({ abierto, doc, borrador, onCambio, proyectos, tipos, onCerrar, onTerminar }: Props) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!borrador.projectId || !borrador.docTypeId || !borrador.title) {
      setError("Completa los campos obligatorios");
      notifyError("Completa los campos obligatorios");
      return;
    }
    setSaving(true);
    setError("");
    const comun = {
      expires_on: borrador.expiry || null,
      title: borrador.title,
      summary: borrador.summary || null,
      github_url: borrador.github || null,
      preview_md: borrador.preview || null,
      visibility: borrador.visibility,
      status: borrador.status,
    };
    try {
      if (doc) {
        const updated = await updateProjectDoc(doc.id, { ...comun, expected_version: doc.version });
        queryClient.setQueryData<PortalDocumentsData>(QK.portalDocuments(), (old) =>
          old ? { ...old, docsData: old.docsData.map((item) => (item.id === updated.id ? updated : item)) } : old,
        );
      } else {
        const created = await createProjectDoc({
          ...comun,
          project_id: Number(borrador.projectId),
          doc_type_id: Number(borrador.docTypeId),
          enabled: true,
        });
        queryClient.setQueryData<PortalDocumentsData>(QK.portalDocuments(), (old) =>
          old ? { ...old, docsData: [created, ...old.docsData] } : old,
        );
      }
      void queryClient.invalidateQueries({ queryKey: QK.projectDocs({ project_id: Number(borrador.projectId) }) });
      notifySuccess(doc ? "Documento actualizado" : "Documento creado");
      onTerminar();
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo guardar el documento";
      setError(message);
      notifyError("No se pudo guardar el documento", message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={abierto} title={doc ? "Editar documento" : "Nuevo documento"} onClose={saving ? () => undefined : onCerrar}>
      <form className="entity-form" onSubmit={handleSubmit}>
        {error && <p className="form-error" role="alert">{error}</p>}
        <select aria-label="Proyecto" value={borrador.projectId} onChange={(event) => onCambio({ projectId: event.target.value })} required>
          <option value="">Selecciona un proyecto</option>
          {proyectos.map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </select>
        <select aria-label="Tipo de documento" value={borrador.docTypeId} onChange={(event) => onCambio({ docTypeId: event.target.value })} required>
          <option value="">Selecciona un tipo de documento</option>
          {tipos.map((docType) => (
            <option key={docType.id} value={docType.id}>{docType.name}</option>
          ))}
        </select>
        <input aria-label="Título" placeholder="Título" value={borrador.title} onChange={(event) => onCambio({ title: event.target.value })} required />
        <input aria-label="Resumen corto" placeholder="Resumen corto" value={borrador.summary} onChange={(event) => onCambio({ summary: event.target.value })} />
        <input aria-label="Enlace del documento" placeholder="Enlace del documento" value={borrador.github} onChange={(event) => onCambio({ github: event.target.value })} />
        <textarea aria-label="Vista previa en Markdown" placeholder="Vista previa en Markdown" value={borrador.preview} onChange={(event) => onCambio({ preview: event.target.value })} rows={6} />
        <ExpirationField value={borrador.expiry} onChange={(expiry) => onCambio({ expiry })} />
        {doc?.client_decision && <p className="muted-small">Cambiar la vigencia o el contenido abre una nueva revisión del cliente.</p>}
        <div className="table-row table-row-wide">
          <select aria-label="Visibilidad" value={borrador.visibility} onChange={(event) => onCambio({ visibility: event.target.value })}>
            <option value="internal">Interno</option>
            <option value="client">Cliente</option>
          </select>
          <select aria-label="Estado" value={borrador.status} onChange={(event) => onCambio({ status: event.target.value })}>
            <option value="draft">Borrador</option>
            <option value="active">Activo</option>
            <option value="archived">Archivado</option>
          </select>
        </div>
        <div className="panel-actions">
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? "Guardando…" : doc ? "Actualizar" : "Crear"}
          </button>
          <button className="button button-ghost" type="button" onClick={onTerminar} disabled={saving}>
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}
