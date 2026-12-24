"use client";

import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Download, File, FileBarChart2, FileSpreadsheet, FileText, ExternalLink } from "lucide-react";

import {
  createProjectDoc,
  DocTypeItem,
  downloadFile,
  getDocTypes,
  getMe,
  getProjectDocFile,
  getProjectDocs,
  getProjects,
  ProjectDocItem,
  ProjectItem,
  updateProjectDoc,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { ApiError, esRechazoDeSesion, SessionExpiredError } from "@/lib/session-expired";
import { QK } from "@/lib/query-keys";
import { MarkdownSeguro } from "@/components/ui/markdown-seguro";
import { Modal } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { buildDocumentDossier } from "@/lib/document-dossier";
import { DocumentValidity, ExpirationField } from "@/components/docs/document-validity";
import { DecisionDocumento } from "@/components/portal/decision-documento";

// ── File type helpers ─────────────────────────────────────────────────────────
function fileIcon(typeName: string, url?: string | null) {
  const lower = (typeName + " " + (url ?? "")).toLowerCase();
  if (lower.includes("xlsx") || lower.includes("excel") || lower.includes("hoja"))
    return { icon: <FileSpreadsheet size={24} />, color: "#10B981", bg: "rgba(16,185,129,0.12)" };
  if (lower.includes("pdf") || lower.includes("reporte") || lower.includes("contrato") || lower.includes("sla") || lower.includes("acta"))
    return { icon: <FileBarChart2 size={24} />, color: "#EF4444", bg: "rgba(239,68,68,0.12)" };
  if (lower.includes("word") || lower.includes("manual") || lower.includes("runbook") || lower.includes("procedimiento"))
    return { icon: <FileText size={24} />, color: "#0098E0", bg: "rgba(59,130,246,0.12)" };
  return { icon: <File size={24} />, color: "var(--primary)", bg: "rgba(59,130,246,0.10)" };
}

const STATUS_BADGE: Record<string, { cls: string; label: string }> = {
  ACTIVE:   { cls: "badge-active",    label: "Activo"    },
  DRAFT:    { cls: "badge-pending",   label: "Borrador"  },
  ARCHIVED: { cls: "badge-archived",  label: "Archivado" },
  active:   { cls: "badge-active",    label: "Activo"    },
  draft:    { cls: "badge-pending",   label: "Borrador"  },
  archived: { cls: "badge-archived",  label: "Archivado" },
};

type PortalDocumentsData = {
  me: Awaited<ReturnType<typeof getMe>>;
  docsData: ProjectDocItem[];
};

function isTransient(error: unknown) {
  return error instanceof TypeError || (error instanceof ApiError &&
    (error.status === 408 || error.status === 429 || error.status >= 500));
}

export default function PortalDocumentsPage() {
  const [error, setError] = useState("");
  const [searchText, setSearchText] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [filterProjectId, setFilterProjectId] = useState("");
  const [filterDocTypeId, setFilterDocTypeId] = useState("");
  const [validity, setValidity] = useState("");
  const [formExpiry, setFormExpiry] = useState("");
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [preparingDossier, setPreparingDossier] = useState(false);

  const [editingDoc, setEditingDoc] = useState<ProjectDocItem | null>(null);
  const [formProjectId, setFormProjectId] = useState("");
  const [formDocTypeId, setFormDocTypeId] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formSummary, setFormSummary] = useState("");
  const [formGithub, setFormGithub] = useState("");
  const [formPreview, setFormPreview] = useState("");
  const [formVisibility, setFormVisibility] = useState("internal");
  const [formStatus, setFormStatus] = useState("draft");
  const [saving, setSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const queryClient = useQueryClient();
  const { data, isLoading, isFetching, refetch, error: queryError } = useQuery<PortalDocumentsData>({
    queryKey: QK.portalDocuments(),
    retry: false,
    queryFn: async () => {
      const [me, docs] = await Promise.allSettled([getMe(), getProjectDocs()]);
      // Una denegación prevalece aunque la otra petición sufra un fallo de red.
      if (docs.status === "rejected" && !isTransient(docs.reason)) throw docs.reason;
      if (me.status === "rejected") throw me.reason;
      if (docs.status === "rejected") throw docs.reason;
      return { me: me.value, docsData: docs.value };
    },
  });

  const projectsQuery = useQuery<ProjectItem[]>({ queryKey: QK.projects(), queryFn: getProjects });
  const docTypesQuery = useQuery<DocTypeItem[]>({ queryKey: QK.docTypes(), queryFn: getDocTypes });

  const failures = [queryError, projectsQuery.error, docTypesQuery.error];
  const denied = failures.find((error) => error instanceof SessionExpiredError || esRechazoDeSesion(error));
  const documentError = denied || queryError;
  const visibleData = !documentError || isTransient(documentError) ? data : undefined;
  const dossierBlocked = failures.some(Boolean);
  const loadError = documentError
    ? documentError instanceof Error
      ? documentError.message
      : "No se pudo cargar documentos"
    : "";

  const role = visibleData?.me.role ?? "client";
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const docTypes = useMemo(
    () => (docTypesQuery.data ?? []).filter((item) => item.is_active),
    [docTypesQuery.data],
  );
  const canManageDocuments = role !== "client" && !documentError && !!projectsQuery.data && !!docTypesQuery.data;
  const docs = useMemo(() => visibleData?.docsData ?? [], [visibleData]);

  const previewDoc = docs.find((doc) => doc.id === previewId);

  const query = searchText.trim().toLowerCase();
  const filteredDocs = useMemo(() =>
    docs.filter((doc) => {
      if (filterProjectId && doc.project_id !== Number(filterProjectId)) return false;
      if (validity === "expired" && !doc.expired) return false;
      if (validity === "current" && doc.expired) return false;
      if (filterDocTypeId && doc.doc_type_id !== Number(filterDocTypeId)) return false;
      return !query || [doc.title, doc.summary, doc.preview_md].some(
        (text) => text?.toLowerCase().includes(query),
      );
    }),
  [docs, filterProjectId, filterDocTypeId, query, validity]);

  const docTypeMap = useMemo(() => {
    const map = new Map<number, string>();
    // Todos, no solo los activos: un documento antiguo puede usar un tipo ya inactivo.
    (docTypesQuery.data ?? []).forEach((docType) => map.set(docType.id, docType.name));
    return map;
  }, [docTypesQuery.data]);

  const projectMap = useMemo(() => {
    const map = new Map<number, string>();
    projects.forEach((project) => map.set(project.id, project.name));
    return map;
  }, [projects]);

  function startEdit(doc: ProjectDocItem) {
    setEditingDoc(doc);
    setFormProjectId(String(doc.project_id));
    setFormDocTypeId(String(doc.doc_type_id));
    setFormTitle(doc.title);
    setFormExpiry(doc.expires_on ?? "");
    setFormSummary(doc.summary || "");
    setFormGithub(doc.github_url || "");
    setFormPreview(doc.preview_md || "");
    setFormVisibility(doc.visibility);
    setFormStatus(doc.status);
    setEditorOpen(true);
  }

  function openNew() {
    resetForm();
    setEditorOpen(true);
  }

  function resetForm() {
    setEditingDoc(null);
    setFormProjectId("");
    setFormDocTypeId("");
    setFormTitle("");
    setFormExpiry("");
    setFormSummary("");
    setFormGithub("");
    setFormPreview("");
    setFormVisibility("internal");
    setFormStatus("draft");
  }

  function closeEditor() {
    setEditorOpen(false);
    resetForm();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!formProjectId || !formDocTypeId || !formTitle) {
      setError("Completa los campos obligatorios");
      notifyError("Completa los campos obligatorios");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (editingDoc) {
        const updated = await updateProjectDoc(editingDoc.id, {
          expires_on: formExpiry || null,
          expected_version: editingDoc.version,
          title: formTitle,
          summary: formSummary || null,
          github_url: formGithub || null,
          preview_md: formPreview || null,
          visibility: formVisibility,
          status: formStatus,
        });
        queryClient.setQueryData<PortalDocumentsData>(["portal-documents"], (old) =>
          old ? { ...old, docsData: old.docsData.map((item) => (item.id === updated.id ? updated : item)) } : old,
        );
      } else {
        const created = await createProjectDoc({
          expires_on: formExpiry || null,
          project_id: Number(formProjectId),
          doc_type_id: Number(formDocTypeId),
          title: formTitle,
          summary: formSummary || null,
          github_url: formGithub || null,
          preview_md: formPreview || null,
          visibility: formVisibility,
          status: formStatus,
          enabled: true,
        });
        queryClient.setQueryData<PortalDocumentsData>(["portal-documents"], (old) =>
          old ? { ...old, docsData: [created, ...old.docsData] } : old,
        );
      }
      void queryClient.invalidateQueries({ queryKey: QK.projectDocs({ project_id: Number(formProjectId) }) });
      notifySuccess(editingDoc ? "Documento actualizado" : "Documento creado");
      closeEditor();
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo guardar el documento";
      setError(message);
      notifyError("No se pudo guardar el documento", message);
    } finally {
      setSaving(false);
    }
  }

  function clearFilters() {
    setSearchText("");
    setFilterProjectId("");
    setFilterDocTypeId("");
    setValidity("");
    searchInput.current?.focus();
  }

  async function downloadDossier() {
    if (dossierBlocked || preparingDossier || filteredDocs.length === 0) return;
    const visibleIds = new Map(filteredDocs.map((doc) => [doc.id, doc]));
    setPreparingDossier(true);
    try {
      // Refresca los permisos antes de incluir incluso los documentos que solo tienen enlace.
      const visibleNow = (await getProjectDocs()).filter((doc) => visibleIds.has(doc.id));
      if (visibleNow.length !== visibleIds.size || visibleNow.some(doc => {
        const shown = visibleIds.get(doc.id);
        return shown?.version !== doc.version || shown?.expired !== doc.expired;
      })) {
        void refetch();
        throw new Error("Cambió la lista de documentos disponibles. Actualiza la página y vuelve a intentarlo.");
      }
      const dossier = await buildDocumentDossier(visibleNow, getProjectDocFile);
      const url = URL.createObjectURL(dossier);
      const link = document.createElement("a");
      link.href = url;
      link.download = "dossier-documentos.zip";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifyError("No se pudo armar el dossier", error instanceof Error ? error.message : "");
    } finally {
      setPreparingDossier(false);
    }
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <h2>Documentos</h2>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {documentError && (
        <div className="form-error" role="alert">
          {loadError}{visibleData && " Se muestran los últimos documentos cargados."}
          {!denied && <button type="button" className="button button-secondary" disabled={isFetching} onClick={() => void refetch()}>Reintentar</button>}
        </div>
      )}

      <article className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Repositorio</p>
            <h3>Documentos disponibles</h3>
          </div>
          {role !== "client" ? (
            <div className="panel-actions">
              <button className="button button-primary" type="button" onClick={openNew} disabled={!canManageDocuments}>
                Nuevo documento
              </button>
            </div>
          ) : (
            <div className="panel-actions">
              <button
                className="button button-secondary"
                type="button"
                onClick={downloadDossier}
                disabled={preparingDossier || dossierBlocked || filteredDocs.length === 0}
                aria-busy={preparingDossier}
                aria-describedby="dossier-scope"
              >
                <Download size={14} />
                {preparingDossier ? "Preparando dossier…" : "Descargar dossier"}
              </button>
            </div>
          )}
        </div>
        {role === "client" && (
          <p id="dossier-scope" className="muted-small">Incluye solo los documentos visibles con estos filtros.</p>
        )}
        {!loadError && projectsQuery.isError && (
          <p className="form-error" role="alert">No se pudo cargar la lista de proyectos. Los documentos siguen disponibles.</p>
        )}
        {!loadError && docTypesQuery.isError && (
          <p className="form-error" role="alert">No se pudo cargar el catálogo de tipos. Los documentos siguen disponibles.</p>
        )}
        {/* Filters */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 4 }}>
          <input
            type="search"
            ref={searchInput}
            aria-label="Buscar en título, resumen o vista previa"
            placeholder="Buscar en documentos"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            style={{ flex: "1 1 220px", minWidth: 0 }}
          />
          <select aria-label="Filtrar por proyecto" value={filterProjectId} onChange={(e) => setFilterProjectId(e.target.value)} disabled={!projectsQuery.data || !!loadError} style={{ flex: "1 1 180px", minWidth: 0 }}>
            <option value="">Todos los proyectos</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select aria-label="Filtrar por tipo" value={filterDocTypeId} onChange={(e) => setFilterDocTypeId(e.target.value)} disabled={!docTypesQuery.data || !!loadError} style={{ flex: "1 1 180px", minWidth: 0 }}>
            <option value="">Todos los tipos</option>
            {docTypes.map((dt) => <option key={dt.id} value={dt.id}>{dt.name}</option>)}
          </select>
          <select aria-label="Filtrar por vigencia" value={validity} onChange={e => setValidity(e.target.value)}
            disabled={!visibleData || !!loadError} style={{ flex: "1 1 160px", minWidth: 0 }}>
            <option value="">Toda vigencia</option>
            <option value="current">Vigentes y sin vencimiento</option>
            <option value="expired">Vencidos</option>
          </select>
          {(searchText || filterProjectId || filterDocTypeId || validity) && (
            <button className="button button-ghost button-sm" type="button" onClick={clearFilters}>
              Limpiar filtros
            </button>
          )}
          <span style={{ color: "var(--muted)", fontSize: "0.78rem", marginLeft: "auto" }}>
            {visibleData ? `${filteredDocs.length} documento${filteredDocs.length !== 1 ? "s" : ""}` : ""}
          </span>
        </div>

        {isLoading ? (
          <EmptyState icon={FileText} title="Cargando documentos…" />
        ) : !visibleData ? null : filteredDocs.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={docs.length === 0 ? "Aún no hay documentos." : "Ningún documento con estos filtros."}
            description={docs.length === 0 ? undefined : "Prueba con otro término o limpia los filtros para ver todos los documentos disponibles."}
          />
        ) : (
          <div className="doc-grid">
            {filteredDocs.map((doc) => {
              const typeName  = docTypeMap.get(doc.doc_type_id) ?? "Documento";
              const { icon, color, bg } = fileIcon(typeName, doc.github_url);
              const statusInfo = STATUS_BADGE[doc.status] ?? { cls: "badge-draft", label: doc.status };
              const isPdf = (doc.github_url ?? "").toLowerCase().includes(".pdf");
              return (
                <article className="panel doc-card" key={doc.id}>
                  {/* Status badge — absolute top-right */}
                  <span className={`badge ${doc.expired ? "badge-rejected" : statusInfo.cls} doc-card__status`}>{doc.expired ? "Vencido" : statusInfo.label}</span>

                  {/* Icon + title */}
                  <div className="doc-card__head">
                    <div className="doc-card__icon" style={{ background: bg, color }}>
                      {icon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p className="eyebrow" style={{ marginBottom: 2 }}>{typeName}</p>
                      <h3 style={{ margin: 0, fontSize: "0.95rem", lineHeight: 1.3, overflowWrap: "anywhere" }}>{doc.title}</h3>
                    </div>
                  </div>

                  {/* Meta */}
                  <p className="doc-meta" style={{ marginTop: 0, fontSize: "0.78rem" }}>
                    {projectMap.get(doc.project_id) || `Proyecto #${doc.project_id}`}
                  </p>
                  {doc.summary && <p className="doc-summary" style={{ fontSize: "0.82rem", margin: 0 }}>{doc.summary}</p>}

                  <DocumentValidity doc={doc} />
                  <DecisionDocumento
                    doc={doc}
                    esCliente={role === "client"}
                    onDecidido={() => queryClient.invalidateQueries({ queryKey: QK.portalDocuments() })}
                  />

                  {/* Actions */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: "auto", paddingTop: 4 }}>
                    {((doc.github_url && isPdf) || (!doc.github_url && doc.preview_md)) && (
                      <button className="button button-primary button-sm" type="button"
                        onClick={() => setPreviewId(doc.id)} style={{ flex: 1, gap: 5 }}>
                        Ver documento
                      </button>
                    )}
                    {doc.github_url && !isPdf && (
                      <a className="button button-primary button-sm" href={doc.github_url} target="_blank" rel="noreferrer" style={{ flex: 1, gap: 5 }}>
                        <ExternalLink size={12} /> Abrir
                      </a>
                    )}
                    {doc.file_url && (
                      <button className="button button-secondary button-sm" type="button" style={{ gap: 5 }}
                        onClick={() =>
                          downloadFile(`/project-docs/${doc.id}/download`, doc.title).catch((err) =>
                            notifyError("No se pudo descargar el documento", err instanceof Error ? err.message : ""),
                          )
                        }>
                        <Download size={12} /> Descargar
                      </button>
                    )}
                    {role !== "client" && (
                      <button className="button button-ghost button-sm" type="button" onClick={() => startEdit(doc)} disabled={!canManageDocuments}>Editar</button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </article>

      {/* Preview modal — iframe for PDF, external link for others */}
      <Modal isOpen={!!previewDoc} title={previewDoc?.title ?? "Vista previa"} onClose={() => setPreviewId(null)}>
        {previewDoc && <DocumentValidity doc={previewDoc} />}
        {previewDoc?.github_url ? (() => {
          const url = previewDoc.github_url;
          const isPdf = url.toLowerCase().includes(".pdf");
          return isPdf ? (
            <div>
              <iframe
                src={url}
                style={{ width: "100%", height: 480, border: "none", borderRadius: 8, background: "var(--row)" }}
                title={previewDoc.title}
              />
              <div style={{ marginTop: 10, textAlign: "right" }}>
                <a className="button button-secondary button-sm" href={url} target="_blank" rel="noreferrer">
                  <ExternalLink size={12} /> Abrir en nueva pestaña
                </a>
              </div>
            </div>
          ) : (
            <div style={{ textAlign: "center", padding: "32px 0" }}>
              <p style={{ color: "var(--muted)", marginBottom: 16 }}>Este documento se abre en una aplicación externa.</p>
              <a className="button button-primary" href={url} target="_blank" rel="noreferrer" style={{ gap: 8 }}>
                <ExternalLink size={14} /> Abrir documento
              </a>
            </div>
          );
        })() : (
          previewDoc?.preview_md?.trim() ? (
            <MarkdownSeguro markdown={previewDoc.preview_md} />
          ) : (
            <div className="empty-state">Sin URL de acceso para este documento.</div>
          )
        )}
      </Modal>

      {role !== "client" ? (
        <Modal
          isOpen={editorOpen && canManageDocuments}
          title={editingDoc ? "Editar documento" : "Nuevo documento"}
          onClose={closeEditor}
        >
          <form className="entity-form" onSubmit={handleSubmit}>
            <select aria-label="Proyecto" value={formProjectId} onChange={(event) => setFormProjectId(event.target.value)} required>
              <option value="">Selecciona un proyecto</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <select aria-label="Tipo de documento" value={formDocTypeId} onChange={(event) => setFormDocTypeId(event.target.value)} required>
              <option value="">Selecciona un tipo de documento</option>
              {docTypes.map((docType) => (
                <option key={docType.id} value={docType.id}>
                  {docType.name}
                </option>
              ))}
            </select>
            <input aria-label="Título" placeholder="Título" value={formTitle} onChange={(event) => setFormTitle(event.target.value)} required />
            <input aria-label="Resumen corto" placeholder="Resumen corto" value={formSummary} onChange={(event) => setFormSummary(event.target.value)} />
            <input aria-label="Enlace del documento" placeholder="Enlace del documento" value={formGithub} onChange={(event) => setFormGithub(event.target.value)} />
            <textarea aria-label="Vista previa en Markdown" placeholder="Vista previa en Markdown" value={formPreview} onChange={(event) => setFormPreview(event.target.value)} rows={6} />
            <ExpirationField value={formExpiry} onChange={setFormExpiry} />
            {editingDoc?.client_decision && <p className="muted-small">Cambiar la vigencia o el contenido abre una nueva revisión del cliente.</p>}
            <div className="table-row table-row-wide">
              <select aria-label="Visibilidad" value={formVisibility} onChange={(event) => setFormVisibility(event.target.value)}>
                <option value="internal">Interno</option>
                <option value="client">Cliente</option>
              </select>
              <select aria-label="Estado" value={formStatus} onChange={(event) => setFormStatus(event.target.value)}>
                <option value="draft">Borrador</option>
                <option value="active">Activo</option>
                <option value="archived">Archivado</option>
              </select>
            </div>
            <div className="panel-actions">
              <button className="button button-primary" type="submit" disabled={saving}>
                {saving ? "Guardando…" : editingDoc ? "Actualizar" : "Crear"}
              </button>
              <button className="button button-ghost" type="button" onClick={closeEditor}>
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}
