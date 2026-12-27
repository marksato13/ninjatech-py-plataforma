"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Modal } from "@/components/ui/modal";
import { getDocTypes, getProjectDocs, getProjectMembers, getWorkflowTemplates } from "@/lib/api";
import type { PlanStep, PlanStepAssignment, PlanStepStatusInput } from "@/lib/api/project-plan";
import { QK } from "@/lib/query-keys";
import { AvisoBloque } from "@/components/proyectos/aviso-bloque";

const fieldClass = "input min-h-11 min-w-0";
const commercialDocumentTypes = new Set(["Propuesta comercial", "Cotización del proyecto"]);

type DialogProps = { busy: boolean; onClose: () => void };

export function AbrirBorradorPlan({ serviceId, busy, onClose, onOpen }: DialogProps & {
  serviceId: number | null;
  onOpen: (templateId: number | null) => void;
}) {
  const [templateId, setTemplateId] = useState("");
  const templates = useQuery({ queryKey: QK.workflowTemplates(), queryFn: getWorkflowTemplates });
  const options = (templates.data ?? []).filter((item) =>
    item.status === "published" && (item.service_id === null || item.service_id === serviceId));
  const selection = options.find((item) => String(item.id) === templateId);

  return (
    <Modal isOpen title="Abrir borrador" onClose={onClose}>
      <form className="grid min-w-0 gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (!templateId || (selection && !templates.isError)) onOpen(selection?.id ?? null);
      }}>
        <label className="form-field">
          <span className="form-label">Punto de partida</span>
          <select className={fieldClass} value={templateId} onChange={(event) => setTemplateId(event.target.value)} disabled={busy}>
            <option value="">Borrador vacío</option>
            {options.map((item) => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}
          </select>
        </label>
        {templates.isPending && <p className="muted-small m-0" role="status">Cargando plantillas…</p>}
        {templates.isError && (
          <AvisoBloque que="las plantillas" error={templates.error}
            onRetry={() => void templates.refetch()} retrying={templates.isFetching || busy} />
        )}
        {!templates.isPending && !templates.isError && options.length === 0 && (
          <p className="muted-small m-0">No hay plantillas publicadas para este proyecto.</p>
        )}
        <button type="submit" className="button button-primary min-h-11 justify-self-start"
          disabled={busy || (!!templateId && (!selection || templates.isError))}>Abrir borrador</button>
      </form>
    </Modal>
  );
}

export function AsignarPasoPlan({ projectId, step, busy, onClose, onAssign }: DialogProps & {
  projectId: number;
  step: PlanStep;
  onAssign: (assignment: PlanStepAssignment) => void;
}) {
  const [owner, setOwner] = useState(step.owner_user_id?.toString() ?? "");
  const [due, setDue] = useState(step.due_at ?? "");
  const team = useQuery({ queryKey: QK.projectMembers(projectId), queryFn: () => getProjectMembers(projectId) });
  const members = team.data ?? [];
  const originalOwner = step.owner_user_id;
  const ownerMissing = originalOwner !== null && !members.some((member) => member.user_id === originalOwner);
  const validOwner = !owner || Number(owner) === originalOwner || members.some((member) => member.user_id === Number(owner));

  return (
    <Modal isOpen title="Asignar responsable y fecha" onClose={onClose}>
      <form className="grid min-w-0 gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (validOwner) onAssign({ owner_user_id: owner ? Number(owner) : null, due_at: due || null });
      }}>
        <p className="m-0 font-semibold">{step.title}</p>
        <label className="form-field">
          <span className="form-label">Responsable</span>
          <select className={fieldClass} value={owner} onChange={(event) => setOwner(event.target.value)} disabled={busy || team.isPending || team.isError}>
            <option value="">Sin responsable</option>
            {ownerMissing && <option value={originalOwner ?? ""}>{step.owner_name ?? `Usuario #${originalOwner}`}</option>}
            {members.map((member) => (
              <option key={member.id} value={member.user_id}>{member.user_name ?? member.user_email ?? `Usuario #${member.user_id}`}</option>
            ))}
          </select>
        </label>
        {team.isPending && <p className="muted-small m-0" role="status">Cargando equipo…</p>}
        {team.isError && (
          <AvisoBloque que="el equipo" error={team.error} onRetry={() => void team.refetch()} retrying={team.isFetching || busy} />
        )}
        <label className="form-field">
          <span className="form-label">Fecha límite</span>
          <input type="date" className={fieldClass} value={due} onChange={(event) => setDue(event.target.value)} disabled={busy} />
        </label>
        <button type="submit" className="button button-primary min-h-11 justify-self-start" disabled={busy || !validOwner}>
          Guardar asignación
        </button>
      </form>
    </Modal>
  );
}

export function CerrarPasoPlan({ projectId, step, needsDocument, busy, onClose, onComplete }: DialogProps & {
  projectId: number;
  step: PlanStep;
  needsDocument: boolean;
  onComplete: (change: PlanStepStatusInput) => void;
}) {
  const [documentId, setDocumentId] = useState("");
  const [note, setNote] = useState("");
  const docs = useQuery({ queryKey: QK.projectDocs({ project_id: projectId }), queryFn: () => getProjectDocs({ project_id: projectId }) });
  const types = useQuery({ queryKey: QK.docTypes(), queryFn: getDocTypes });
  const typeNames = new Map((types.data ?? []).map((type) => [type.id, type.name]));
  const options = (docs.data ?? []).filter((doc) => {
    const name = typeNames.get(doc.doc_type_id) ?? doc.doc_type_name;
    const hasReference = [doc.github_url, doc.file_url].some((url) => url?.startsWith("https://") || url?.startsWith("http://"))
      || doc.file_url === `/api/v1/project-docs/${doc.id}/download`;
    return doc.enabled && !!name && !commercialDocumentTypes.has(name) && hasReference;
  });
  const loading = docs.isPending || types.isPending;
  const failed = docs.isError || types.isError;
  const selected = !loading && !failed ? options.find((item) => String(item.id) === documentId) : undefined;
  const cleanNote = note.trim();
  const valid = (!documentId || !!selected) && (needsDocument ? !!selected : !!selected || cleanNote.length >= 3)
    && (!cleanNote || cleanNote.length >= 3);

  return (
    <Modal isOpen title="Cerrar paso" onClose={onClose}>
      <form className="grid min-w-0 gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (valid) onComplete({ status: "done", evidence_doc_id: selected?.id ?? null, note: cleanNote || null });
      }}>
        <p className="m-0 font-semibold">{step.title}</p>
        <p className="muted-small m-0">{step.closure_rule}</p>
        <label className="form-field">
          <span className="form-label">{needsDocument ? "Documento del proyecto (obligatorio)" : "Documento del proyecto"}</span>
          <select className={fieldClass} value={documentId} required={needsDocument}
            onChange={(event) => setDocumentId(event.target.value)} disabled={busy || loading || failed}>
            <option value="">Sin documento</option>
            {options.map((doc) => <option key={doc.id} value={doc.id}>{doc.title}</option>)}
          </select>
        </label>
        <p className="muted-small m-0">Elige un documento con archivo o enlace. Los documentos comerciales no sirven como evidencia.</p>
        {loading && <p className="muted-small m-0" role="status">Cargando documentos…</p>}
        {failed && (
          // Se repite solo la consulta que falló; la nota escrita se conserva.
          <AvisoBloque que="los documentos disponibles" error={docs.error ?? types.error}
            retrying={docs.isFetching || types.isFetching || busy} onRetry={() => {
              if (docs.isError) void docs.refetch();
              if (types.isError) void types.refetch();
            }} />
        )}
        {!loading && !failed && options.length === 0 && <p className="muted-small m-0">No hay documentos aptos para el cierre.</p>}
        <label className="form-field">
          <span className="form-label">{needsDocument || selected ? "Nota (opcional)" : "Nota de cierre"}</span>
          <textarea className={fieldClass} rows={3} value={note} minLength={3} maxLength={500}
            onChange={(event) => setNote(event.target.value)} placeholder="Qué se entregó" disabled={busy} />
        </label>
        <button type="submit" className="button button-primary min-h-11 justify-self-start" disabled={busy || !valid}>Cerrar paso</button>
      </form>
    </Modal>
  );
}
