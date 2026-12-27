"use client";

import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";

import { MarcaIcono } from "@/components/ui/marca-icono";
import { Modal } from "@/components/ui/modal";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import {
  createProjectEvidence, deleteProjectEvidence, getProjectEvidence, getRequisitos, updateProjectEvidence,
  type ProjectEvidence, type ProjectEvidenceInput, type TeamEvidence,
} from "@/lib/api";
import { EVIDENCE_STEP_LABELS, EVIDENCE_STEPS } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { AvisoBloque } from "@/components/proyectos/aviso-bloque";
import { projectEvidenceFormSchema, type ProjectEvidenceFormValues } from "@/lib/validation";

const tools = [
  "Claude Design", "Figma", "GitHub", "Draw.io", "Penpot", "HTML y CSS", "Playwright", "Postman", "Docker", "Excel",
];
const iconButton = "button button-ghost button-icon !min-h-11 !w-11";
const field = "min-w-0 min-h-11";
const label = "grid min-w-0 gap-1 text-sm";

type EvidenceMode = "equipo" | "cliente";
type EvidenceEditorState = { evidence?: TeamEvidence };
type EvidenceChange =
  | { action: "save"; id?: number; payload: ProjectEvidenceInput }
  | { action: "remove"; id: number };

export function useProjectEvidence(projectId: number, modo: EvidenceMode) {
  const query = useQuery({
    queryKey: QK.projectEvidence(projectId),
    queryFn: ({ signal }) => getProjectEvidence(projectId, signal),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

  // La vista cliente de la API ya aplica visibilidad y oculta códigos internos.
  const items = modo === "cliente" ? query.data?.items.filter((item) => !("can_edit" in item)) : query.data?.items;
  return { query, items };
}

export function EvidenceLink({ evidence, compact = false }: { evidence: ProjectEvidence; compact?: boolean }) {
  const showWarning = (!("client_visible" in evidence) || evidence.client_visible)
    && /^https:\/\/github\.com\.?(?=[:/?#]|$)/i.test(evidence.url);

  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <a href={evidence.url} target="_blank" rel="noopener noreferrer"
        className={`inline-flex min-h-11 min-w-11 max-w-full items-center gap-2 underline ${compact ? "text-sm" : "font-medium"}`}>
        {compact && evidence.tool && (
          <span aria-hidden="true" className="flex shrink-0 empty:hidden"><MarcaIcono nombre={evidence.tool} iniciales={false} size={16} /></span>
        )}
        <span className="min-w-0">
          {evidence.title} <ExternalLink size={12} aria-hidden="true" className="inline" />
          <span className="sr-only"> (se abre en otra pestaña)</span>
        </span>
      </a>
      {showWarning && <p className="muted-small">Si el repositorio es privado, el cliente no podrá abrirlo</p>}
    </div>
  );
}

export function Evidencias({ projectId, modo }: { projectId: number; modo: EvidenceMode }) {
  const client = useQueryClient();
  const { query, items } = useProjectEvidence(projectId, modo);
  const [editor, setEditor] = useState<EvidenceEditorState | null>(null);
  const team = modo === "equipo";
  const queryKey = QK.projectEvidence(projectId);
  const change = useMutation({
    scope: { id: JSON.stringify(queryKey) },
    mutationFn: (input: EvidenceChange) => {
      if (input.action === "remove") return deleteProjectEvidence(projectId, input.id);
      return input.id === undefined
        ? createProjectEvidence(projectId, input.payload)
        : updateProjectEvidence(projectId, input.id, input.payload);
    },
    onSuccess: async (view, input) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, view);
      if (input.action === "remove") {
        notifySuccess("Evidencia quitada");
      } else {
        setEditor(null);
        notifySuccess(input.id === undefined ? "Evidencia añadida" : "Evidencia guardada");
      }
    },
    onError: (error, input) => {
      if (input.action === "remove") notifyError("No se pudo quitar la evidencia", error.message);
    },
  });

  function openEditor(evidence?: TeamEvidence) {
    change.reset();
    setEditor({ evidence });
  }

  async function remove(evidence: TeamEvidence) {
    if (await confirmAction({ title: "¿Quitar evidencia?", text: evidence.title, confirmText: "Quitar" })) {
      change.mutate({ action: "remove", id: evidence.id });
    }
  }

  if (!team && !items?.length && !query.isError) return null;
  const groups = EVIDENCE_STEPS.map((step) => ({ step, items: items?.filter((item) => item.kind === step) ?? [] }));
  const covered = groups.filter((group) => group.items.length > 0).length;

  return (
    <section className="panel min-w-0 [&_.modal-header_.button-icon]:!min-h-11 [&_.modal-header_.button-icon]:!w-11">
      <div className="panel-head">
        <div>
          <h3>Evidencias</h3>
          {team && items && <p className="muted-small" role="status">{covered} de {EVIDENCE_STEPS.length} pasos con evidencia</p>}
        </div>
        {team && query.data?.can_add && (
          <button type="button" className="button button-primary !min-h-11" disabled={change.isPending} onClick={() => openEditor()}>
            <Plus size={16} aria-hidden="true" /> Añadir evidencia
          </button>
        )}
      </div>

      {team && query.isLoading && <p className="muted-small" role="status">Cargando evidencias…</p>}
      {query.isError && (
        <div className="mb-3">
          <AvisoBloque que="las evidencias" error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        </div>
      )}

      {items && (
        <div className="grid min-w-0 gap-3">
          {groups.map(({ step, items }) => {
            if (!team && items.length === 0) return null;
            return (
              <section key={step} className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3">
                <h4 className="text-sm font-semibold">{EVIDENCE_STEP_LABELS[step]}</h4>
                {items.length === 0 ? <p className="muted-small mt-1">Sin evidencia</p> : (
                  <ul className="m-0 mt-2 grid min-w-0 list-none gap-2 p-0">
                    {items.map((item) => {
                      const teamItem = team && "can_edit" in item ? item : null;
                      return (
                        <li key={item.id} className="flex min-w-0 flex-wrap items-start justify-between gap-2 border-t border-[var(--line)] pt-2">
                          <div className="min-w-0 grow basis-44 [overflow-wrap:anywhere]">
                            {item.tool && (
                              <p className="muted-small flex min-w-0 items-center gap-2">
                                <span aria-hidden="true" className="flex shrink-0 empty:hidden"><MarcaIcono nombre={item.tool} iniciales={false} size={16} /></span>
                                <span className="min-w-0">{item.tool}</span>
                              </p>
                            )}
                            <EvidenceLink evidence={item} />
                            <div className="muted-small flex flex-wrap gap-x-3 gap-y-1">
                              {item.requirement_code && <span>Requisito {item.requirement_code}</span>}
                              {teamItem && <span>{teamItem.client_visible ? "Visible para el cliente" : "Solo equipo"}</span>}
                            </div>
                          </div>
                          {teamItem?.can_edit && (
                            <div className="flex flex-wrap gap-2">
                              <button type="button" className={iconButton} disabled={change.isPending}
                                aria-label={`Editar evidencia ${item.title}`} onClick={() => openEditor(teamItem)}>
                                <Pencil size={16} aria-hidden="true" />
                              </button>
                              <button type="button" className={iconButton} disabled={change.isPending}
                                aria-label={`Quitar evidencia ${item.title}`} onClick={() => remove(teamItem)}>
                                <Trash2 size={16} aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {team && editor && (
        <EvidenceEditor
          projectId={projectId}
          evidence={editor.evidence}
          canShare={query.data?.can_share === true}
          pending={change.isPending}
          error={change.isError && change.variables?.action === "save" ? change.error.message : undefined}
          onClose={() => { if (!change.isPending) setEditor(null); }}
          onSave={(payload) => change.mutate({ action: "save", id: editor.evidence?.id, payload })}
        />
      )}
    </section>
  );
}

function EvidenceEditor({ projectId, evidence, canShare, pending, error, onClose, onSave }: {
  projectId: number;
  evidence?: TeamEvidence;
  canShare: boolean;
  pending: boolean;
  error?: string;
  onClose: () => void;
  onSave: (payload: ProjectEvidenceInput) => void;
}) {
  const id = useId();
  const { data, isError, isPending, error: requirementsError, isFetching, refetch } = useQuery({
    queryKey: QK.levantamiento(projectId),
    queryFn: () => getRequisitos(projectId),
  });
  const requirements = data?.versions[0]?.items ?? [];
  const previousCode = evidence?.requirement_code;
  const { register, handleSubmit, formState: { errors } } = useForm<ProjectEvidenceFormValues>({
    resolver: zodResolver(projectEvidenceFormSchema),
    defaultValues: {
      kind: evidence?.kind ?? EVIDENCE_STEPS[0],
      title: evidence?.title ?? "",
      url: evidence?.url ?? "",
      tool: evidence?.tool ?? "",
      requirement_code: previousCode ?? "",
      client_visible: evidence?.client_visible ?? false,
    },
  });

  function errorProps(name: keyof ProjectEvidenceFormValues) {
    return errors[name] ? { "aria-invalid": true, "aria-describedby": `${id}-${name}` } : {};
  }

  function fieldError(name: keyof ProjectEvidenceFormValues) {
    return errors[name]?.message && <span id={`${id}-${name}`} className="form-error" role="alert">{errors[name].message}</span>;
  }

  return (
    <Modal isOpen title={evidence ? "Editar evidencia" : "Añadir evidencia"} onClose={onClose}>
      <form className="entity-form min-w-0" noValidate onSubmit={handleSubmit((values) => {
        if (pending) return;
        onSave({
          ...values,
          tool: values.tool || null,
          requirement_code: values.requirement_code || null,
          client_visible: canShare ? values.client_visible : (evidence?.client_visible ?? false),
        });
      })}>
        <fieldset className="grid min-w-0 grid-cols-1 gap-3" disabled={pending}>
          <label className={label}>Paso
            <select className={field} {...register("kind")} {...errorProps("kind")}>
              {EVIDENCE_STEPS.map((step) => <option key={step} value={step}>{EVIDENCE_STEP_LABELS[step]}</option>)}
            </select>
            {fieldError("kind")}
          </label>
          <label className={label}>Título
            <input className={field} required maxLength={160} {...register("title")} {...errorProps("title")} />
            {fieldError("title")}
          </label>
          <label className={label}>Enlace
            <input className={field} type="url" required maxLength={500} placeholder="https://" {...register("url")} {...errorProps("url")} />
            {fieldError("url")}
          </label>
          <label className={label}>Herramienta (opcional)
            <input className={field} list={`${id}-tools`} maxLength={40} {...register("tool")} {...errorProps("tool")} />
            {fieldError("tool")}
          </label>
          <datalist id={`${id}-tools`}>
            {tools.map((tool) => <option key={tool} value={tool} />)}
          </datalist>
          <label className={label}>Requisito (opcional)
            <select className={field} {...register("requirement_code")} {...errorProps("requirement_code")}>
              <option value="">Sin requisito</option>
              {previousCode && !requirements.some(({ code }) => code === previousCode) && (
                <option value={previousCode}>Conservar {previousCode}</option>
              )}
              {requirements.map(({ code }) => <option key={code} value={code}>{code}</option>)}
            </select>
            {fieldError("requirement_code")}
          </label>
          {isPending && <p className="muted-small" role="status">Cargando requisitos…</p>}
          {isError && <AvisoBloque que="los requisitos" error={requirementsError} onRetry={() => void refetch()} retrying={isFetching} />}
          {canShare && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="!h-4 !w-4 !p-0 accent-[var(--primary)]" {...register("client_visible")} />
              Mostrar al cliente
            </label>
          )}
        </fieldset>
        {error && <p className="form-error [overflow-wrap:anywhere]" role="alert">{error}</p>}
        <div className="panel-actions">
          <button type="submit" className="button button-primary !min-h-11" disabled={pending}>
            {pending ? "Guardando…" : evidence ? "Guardar cambios" : "Añadir evidencia"}
          </button>
          <button type="button" className="button button-ghost !min-h-11" disabled={pending} onClick={onClose}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}
