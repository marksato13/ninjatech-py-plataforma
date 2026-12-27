"use client";

import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";

import { DocTypeItem, getDocTypes, getMe, getProjectDocFile, getProjectDocs, getProjects, ProjectDocItem, ProjectItem } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { esRechazoDeSesion, SessionExpiredError } from "@/lib/session-expired";
import { QK } from "@/lib/query-keys";
import { ErrorState } from "@/components/ui/query-state";
import { buildDocumentDossier } from "@/lib/document-dossier";
import {
  BORRADOR_VACIO, borradorDe, filtrarDocumentos, isTransient, SIN_FILTROS,
  type BorradorDocumento, type FiltrosDocumentos as Filtros, type PortalDocumentsData,
} from "@/components/portal/documentos/datos";
import { FiltrosDocumentos } from "@/components/portal/documentos/filtros";
import { ListaDocumentos } from "@/components/portal/documentos/lista";
import { FichaDocumento } from "@/components/portal/documentos/ficha";
import { VistaPreviaDocumento } from "@/components/portal/documentos/vista-previa";
import { FormularioDocumento } from "@/components/portal/documentos/formulario";

export default function PortalDocumentsPage() {
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const searchInput = useRef<HTMLInputElement>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [preparingDossier, setPreparingDossier] = useState(false);
  // El borrador sobrevive a un cierre sin querer y a un fallo de los catálogos.
  const [editingDoc, setEditingDoc] = useState<ProjectDocItem | null>(null);
  const [borrador, setBorrador] = useState<BorradorDocumento>(BORRADOR_VACIO);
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
  const loadError = documentError ? (documentError instanceof Error ? documentError.message : "No se pudo cargar documentos") : "";

  const role = visibleData?.me.role ?? "client";
  const esCliente = role === "client";
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const docTypes = useMemo(() => (docTypesQuery.data ?? []).filter((item) => item.is_active), [docTypesQuery.data]);
  const canManageDocuments = !esCliente && !documentError && !!projectsQuery.data && !!docTypesQuery.data;
  const docs = useMemo(() => visibleData?.docsData ?? [], [visibleData]);
  const previewDoc = docs.find((doc) => doc.id === previewId);
  const filteredDocs = useMemo(() => filtrarDocumentos(docs, filtros), [docs, filtros]);

  // Todos los tipos, no solo los activos: un documento antiguo puede usar un tipo ya inactivo.
  const docTypeMap = useMemo(() => new Map((docTypesQuery.data ?? []).map((t) => [t.id, t.name])), [docTypesQuery.data]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  function startEdit(doc: ProjectDocItem) {
    setEditingDoc(doc);
    setBorrador(borradorDe(doc));
    setEditorOpen(true);
  }

  function openNew() {
    // Un documento nuevo a medio escribir se retoma; uno en edición no se mezcla.
    if (editingDoc) {
      setEditingDoc(null);
      setBorrador(BORRADOR_VACIO);
    }
    setEditorOpen(true);
  }

  function finishEditor() {
    setEditorOpen(false);
    setEditingDoc(null);
    setBorrador(BORRADOR_VACIO);
  }

  function clearFilters() {
    setFiltros(SIN_FILTROS);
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

      {documentError && (
        <ErrorState onRetry={denied ? undefined : () => void refetch()} retrying={isFetching}>
          {loadError}{visibleData && " Se muestran los últimos documentos cargados."}
        </ErrorState>
      )}

      <article className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Repositorio</p>
            <h3>Documentos disponibles</h3>
          </div>
          <div className="panel-actions">
            {esCliente ? (
              <button className="button button-secondary" type="button" onClick={downloadDossier}
                disabled={preparingDossier || dossierBlocked || filteredDocs.length === 0}
                aria-busy={preparingDossier} aria-describedby="dossier-scope">
                <Download size={14} />
                {preparingDossier ? "Preparando dossier…" : "Descargar dossier"}
              </button>
            ) : (
              <button className="button button-primary" type="button" onClick={openNew} disabled={!canManageDocuments}>Nuevo documento</button>
            )}
          </div>
        </div>
        {esCliente && <p id="dossier-scope" className="muted-small">Incluye solo los documentos visibles con estos filtros.</p>}
        {!loadError && projectsQuery.isError && (
          <ErrorState onRetry={() => void projectsQuery.refetch()} retrying={projectsQuery.isFetching}>
            No se pudo cargar la lista de proyectos. Los documentos siguen disponibles.
          </ErrorState>
        )}
        {!loadError && docTypesQuery.isError && (
          <ErrorState onRetry={() => void docTypesQuery.refetch()} retrying={docTypesQuery.isFetching}>
            No se pudo cargar el catálogo de tipos. Los documentos siguen disponibles.
          </ErrorState>
        )}
        <FiltrosDocumentos
          filtros={filtros} onChange={(cambio) => setFiltros((actual) => ({ ...actual, ...cambio }))} onLimpiar={clearFilters}
          buscador={searchInput} proyectos={projectsQuery.data} tipos={docTypesQuery.data && docTypes}
          bloqueado={!!loadError} total={visibleData ? filteredDocs.length : null}
        />
        <ListaDocumentos cargando={isLoading} docs={visibleData ? docs : null} filtrados={filteredDocs} onQuitarFiltros={clearFilters}>
          {(doc) => (
            <FichaDocumento
              key={doc.id} doc={doc} esCliente={esCliente} puedeEditar={canManageDocuments}
              tipo={docTypeMap.get(doc.doc_type_id) ?? "Documento"}
              proyecto={projectMap.get(doc.project_id) || `Proyecto #${doc.project_id}`}
              onVer={() => setPreviewId(doc.id)} onEditar={() => startEdit(doc)}
              onDecidido={() => queryClient.invalidateQueries({ queryKey: QK.portalDocuments() })}
            />
          )}
        </ListaDocumentos>
      </article>

      <VistaPreviaDocumento doc={previewDoc} onClose={() => setPreviewId(null)} />

      {!esCliente && (
        <FormularioDocumento
          abierto={editorOpen && canManageDocuments} doc={editingDoc} borrador={borrador}
          onCambio={(cambio) => setBorrador((actual) => ({ ...actual, ...cambio }))}
          proyectos={projects} tipos={docTypes} onCerrar={() => setEditorOpen(false)} onTerminar={finishEditor}
        />
      )}
    </section>
  );
}
