"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ControlDocumento } from "@/components/docs/control-documento";
import { PrepararDocumento } from "@/components/docs/preparar-documento";
import { getProjectDocs, type ProjectDocItem } from "@/lib/api";
import { getDocStatusLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { AvisoBloque } from "@/components/proyectos/aviso-bloque";

export function ProjectDocuments({ projectId, canUploadDocs }: { projectId: number; canUploadDocs: boolean }) {
  const queryClient = useQueryClient();
  const { data: docs = [], isError: docsError, error, isLoading, isFetching, refetch } = useQuery<ProjectDocItem[]>({
    queryKey: QK.projectDocs({ project_id: projectId }),
    queryFn: () => getProjectDocs({ project_id: projectId }),
  });

  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Documentos</p>
          <h3>Documentos vinculados</h3>
        </div>
      </div>
      {canUploadDocs && !docsError && <PrepararDocumento projectId={projectId} docs={docs} />}
      {docsError ? (
        <AvisoBloque que="los documentos" error={error} onRetry={() => void refetch()} retrying={isFetching} />
      ) : isLoading ? (
        <p className="muted-small" role="status">Cargando documentos…</p>
      ) : docs.length === 0 ? (
        <div className="empty-state">No hay documentos vinculados.</div>
      ) : (
        <div className="doc-grid">
          {docs.map((doc) => (
            <article className="panel doc-card" id={"documento-" + doc.id} key={doc.id}>
              <div className="doc-card__head">
                <div>
                  <p className="eyebrow">Documento</p>
                  <h3>{doc.title}</h3>
                </div>
                <span className={`badge badge-${doc.status}`}>{getDocStatusLabel(doc.status)}</span>
              </div>
              {doc.summary ? <p className="doc-summary">{doc.summary}</p> : null}
              {doc.github_url ? (
                <a className="link-inline" href={doc.github_url} target="_blank" rel="noreferrer">
                  Ver en GitHub
                </a>
              ) : null}
              <ControlDocumento key={doc.version} doc={doc} canUpload={canUploadDocs} onCambio={(updated) => {
                const queryKey = QK.projectDocs({ project_id: projectId });
                if (updated) {
                  queryClient.setQueryData<ProjectDocItem[]>(queryKey, (previous) =>
                    previous?.map((item) => item.id === updated.id ? updated : item));
                }
                void queryClient.invalidateQueries({ queryKey });
                void queryClient.invalidateQueries({ queryKey: QK.portalDocuments() });
              }} />
            </article>
          ))}
        </div>
      )}
    </article>
  );
}
