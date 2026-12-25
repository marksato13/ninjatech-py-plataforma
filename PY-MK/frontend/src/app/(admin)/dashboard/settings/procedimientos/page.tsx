"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ClipboardList, Download, Plus } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import {
  deleteWorkflowDraft, getServices, getWorkflowTemplates, importWorkflowCatalog, openWorkflowVersion,
  publishWorkflowVersion, retireWorkflowVersion, type WorkflowStatus, type WorkflowTemplate,
} from "@/lib/api";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { QK } from "@/lib/query-keys";

import { formalityLabels, WorkflowDetails, WorkflowEditor } from "./workflow-dialogs";
import { ConMarca } from "@/components/ui/marca-icono";
import { ErrorState } from "@/components/ui/query-state";

const statusLabels: Record<WorkflowStatus, string> = {
  draft: "Borrador", published: "Publicada", retired: "Retirada",
};
const statusStyles: Record<WorkflowStatus, string> = {
  draft: "badge-pending", published: "badge-active", retired: "badge-archived",
};
const versionActions = {
  next: { run: openWorkflowVersion, label: "Abrir versión siguiente", success: "Borrador de la nueva versión creado" },
  publish: { run: publishWorkflowVersion, label: "Publicar", success: "Versión publicada" },
  retire: { run: retireWorkflowVersion, label: "Retirar", success: "Versión retirada" },
  remove: { run: deleteWorkflowDraft, label: "Quitar borrador", success: "Borrador quitado" },
} as const;

type VersionAction = keyof typeof versionActions;
type Dialog = { mode: "view" | "edit"; template: WorkflowTemplate } | { mode: "create" };

export default function WorkflowTemplatesPage() {
  const role = getStoredUser()?.role ?? "";
  const canRead = isAdminRole(role);
  const canWrite = role === "super_admin";
  const client = useQueryClient();
  const [status, setStatus] = useState<WorkflowStatus | "">("");
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const templates = useQuery({ queryKey: QK.workflowTemplates(), queryFn: getWorkflowTemplates, enabled: canRead });
  const services = useQuery({ queryKey: QK.services(), queryFn: getServices, enabled: canRead });
  const refresh = () => client.invalidateQueries({ queryKey: QK.workflowTemplates() });

  const catalog = useMutation({
    mutationFn: importWorkflowCatalog,
    onSuccess: () => {
      notifySuccess("Catálogo actualizado");
      return refresh();
    },
    onError: (error) => notifyError("No se pudo traer el catálogo", error.message),
  });
  const changeVersion = useMutation({
    mutationFn: ({ action, id }: { action: VersionAction; id: number }): Promise<WorkflowTemplate | void> =>
      versionActions[action].run(id),
    onSuccess: (template, { action }) => {
      notifySuccess(versionActions[action].success);
      if (action === "next" && template) setDialog({ mode: "edit", template });
      return refresh();
    },
    onError: (error) => notifyError("No se pudo completar la acción", error.message),
  });

  async function runAction(action: VersionAction, template: WorkflowTemplate, hasPublished: boolean) {
    if (action !== "next") {
      const messages = {
        publish: hasPublished ? "La versión publicada anterior se retirará." : "El borrador pasará a estar publicado.",
        retire: "La versión quedará en el historial como retirada.",
        remove: "Se quitarán el borrador y sus pasos.",
      };
      const label = versionActions[action].label;
      if (!await confirmAction({
        title: `${label} · v${template.version}`,
        text: `${template.name}. ${messages[action]}`,
        confirmText: label,
      })) return;
    }
    changeVersion.mutate({ action, id: template.id });
  }

  if (!canRead) {
    return <section className="page-stack"><ErrorState>No tienes acceso a procedimientos.</ErrorState></section>;
  }

  const groups = new Map<string, WorkflowTemplate[]>();
  for (const template of templates.data ?? []) {
    const group = groups.get(template.code);
    if (group) group.push(template);
    else groups.set(template.code, [template]);
  }
  const visibleGroups = [...groups].filter(([, group]) => !status || group.some((template) => template.status === status));
  const serviceName = (id: number | null) =>
    id === null ? "Sin servicio" : services.data?.find((service) => service.id === id)?.title ?? `Servicio #${id}`;
  const busy = catalog.isPending || changeVersion.isPending;

  return (
    <section className="page-stack min-w-0">
      <div className="section-heading">
        <div>
          <Link className="button button-ghost !min-h-11" href="/dashboard/settings">
            <ArrowLeft size={16} aria-hidden="true" /> Configuración
          </Link>
          <h2>Procedimientos</h2>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="entity-form min-w-0">
          <label>Estado
            <select className="min-h-11" value={status} onChange={(e) => setStatus(e.target.value as WorkflowStatus | "")}>
              <option value="">Todos</option>
              {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {canWrite && (
          <div className="panel-actions">
            <button className="button button-secondary !min-h-11" type="button" disabled={busy} onClick={() => catalog.mutate()}>
              <Download size={16} aria-hidden="true" /> {catalog.isPending ? "Trayendo…" : "Traer del catálogo"}
            </button>
            <button className="button button-primary !min-h-11" type="button" disabled={busy} onClick={() => setDialog({ mode: "create" })}>
              <Plus size={16} aria-hidden="true" /> Crear
            </button>
          </div>
        )}
      </div>

      {templates.isLoading ? <p className="state-panel" role="status">Cargando procedimientos…</p>
        : templates.isError ? <p className="form-error" role="alert">No se pudieron cargar los procedimientos. {templates.error.message}</p>
        : visibleGroups.length === 0 ? <EmptyState icon={ClipboardList} title={status ? "Sin versiones en este estado" : "Sin procedimientos"} />
        : visibleGroups.map(([code, group]) => {
          const hasDraft = group.some((template) => template.status === "draft");
          const hasPublished = group.some((template) => template.status === "published");
          return (
            <section className="grid min-w-0 gap-2 [overflow-wrap:anywhere]" key={code} aria-label={code}>
              <h3 className="font-semibold">{code}</h3>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {group.filter((template) => !status || template.status === status).map((template) => (
                  <article className="panel grid min-w-0 content-start gap-3" key={template.id}>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span>Versión {template.version}</span>
                      <span className={`badge ${statusStyles[template.status]}`}>{statusLabels[template.status]}</span>
                    </div>
                    <h4 className="font-semibold">{template.name}</h4>
                    <div className="muted-small">{formalityLabels[template.formality]} · <ConMarca nombre={serviceName(template.service_id)} size={13} /> · {template.steps.length} {template.steps.length === 1 ? "paso" : "pasos"}</div>
                    <div className="panel-actions">
                      <button className="button button-secondary !min-h-11" type="button" onClick={() => setDialog({ mode: "view", template })}>Ver</button>
                      {canWrite && template.status === "draft" && (
                        <>
                          <button className="button button-ghost !min-h-11" type="button" disabled={busy} onClick={() => setDialog({ mode: "edit", template })}>Editar</button>
                          <button className="button button-primary !min-h-11" type="button" disabled={busy} onClick={() => runAction("publish", template, hasPublished)}>Publicar</button>
                          <button className="button button-ghost !min-h-11" type="button" disabled={busy} onClick={() => runAction("remove", template, hasPublished)}>Quitar borrador</button>
                        </>
                      )}
                      {canWrite && template.status === "published" && (
                        <button className="button button-ghost !min-h-11" type="button" disabled={busy} onClick={() => runAction("retire", template, hasPublished)}>Retirar</button>
                      )}
                      {canWrite && !hasDraft && (
                        <button className="button button-ghost !min-h-11" type="button" disabled={busy} onClick={() => runAction("next", template, hasPublished)}>{versionActions.next.label}</button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}

      {dialog?.mode === "view" && (
        <WorkflowDetails template={dialog.template} serviceName={serviceName(dialog.template.service_id)} onClose={() => setDialog(null)} />
      )}
      {canWrite && dialog && dialog.mode !== "view" && (
        <WorkflowEditor template={dialog.mode === "edit" ? dialog.template : undefined} onClose={() => setDialog(null)} />
      )}
    </section>
  );
}
