import { Download, ExternalLink, File, FileBarChart2, FileSpreadsheet, FileText } from "lucide-react";

import { downloadFile, type ProjectDocItem } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { DocumentValidity } from "@/components/docs/document-validity";
import { DecisionDocumento } from "@/components/portal/decision-documento";
import { claseArchivo, esPdf, insigniaEstado, type ClaseArchivo } from "./datos";
import styles from "./documentos.module.css";

const ICONOS: Record<ClaseArchivo, { Icono: typeof File; clase: string }> = {
  hoja: { Icono: FileSpreadsheet, clase: styles.iconoHoja },
  pdf: { Icono: FileBarChart2, clase: styles.iconoPdf },
  texto: { Icono: FileText, clase: styles.iconoTexto },
  otro: { Icono: File, clase: styles.icono },
};

type Props = {
  doc: ProjectDocItem;
  tipo: string;
  proyecto: string;
  esCliente: boolean;
  puedeEditar: boolean;
  onVer: () => void;
  onEditar: () => void;
  onDecidido: () => void;
};

export function FichaDocumento({ doc, tipo, proyecto, esCliente, puedeEditar, onVer, onEditar, onDecidido }: Props) {
  const { Icono, clase } = ICONOS[claseArchivo(tipo, doc.github_url)];
  const estado = insigniaEstado(doc);
  const pdf = esPdf(doc.github_url);
  return (
    <article className="panel doc-card">
      <span className={`badge ${estado.cls} doc-card__status`}>{estado.label}</span>

      <div className="doc-card__head">
        <div className={`doc-card__icon ${clase}`}>
          <Icono size={24} />
        </div>
        <div className={styles.titulo}>
          <p className={`eyebrow ${styles.tipo}`}>{tipo}</p>
          <h3 className={styles.nombre}>{doc.title}</h3>
        </div>
      </div>

      <p className={`doc-meta ${styles.proyecto}`}>{proyecto}</p>
      {doc.summary && <p className={`doc-summary ${styles.resumen}`}>{doc.summary}</p>}

      <DocumentValidity doc={doc} />
      <DecisionDocumento doc={doc} esCliente={esCliente} onDecidido={onDecidido} />

      <div className={styles.acciones}>
        {((doc.github_url && pdf) || (!doc.github_url && doc.preview_md)) && (
          <button className={`button button-primary button-sm ${styles.accionPrincipal}`} type="button" onClick={onVer}>
            Ver documento
          </button>
        )}
        {doc.github_url && !pdf && (
          <a className={`button button-primary button-sm ${styles.accionPrincipal}`} href={doc.github_url} target="_blank" rel="noreferrer">
            <ExternalLink size={12} /> Abrir
          </a>
        )}
        {doc.file_url && (
          <button className={`button button-secondary button-sm ${styles.accion}`} type="button"
            onClick={() =>
              downloadFile(`/project-docs/${doc.id}/download`, doc.title).catch((err) =>
                notifyError("No se pudo descargar el documento", err instanceof Error ? err.message : ""),
              )
            }>
            <Download size={12} /> Descargar
          </button>
        )}
        {!esCliente && (
          <button className="button button-ghost button-sm" type="button" onClick={onEditar} disabled={!puedeEditar}>Editar</button>
        )}
      </div>
    </article>
  );
}
