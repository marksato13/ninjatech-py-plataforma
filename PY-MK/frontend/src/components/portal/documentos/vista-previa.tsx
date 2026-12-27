import { ExternalLink } from "lucide-react";

import type { ProjectDocItem } from "@/lib/api";
import { MarkdownSeguro } from "@/components/ui/markdown-seguro";
import { Modal } from "@/components/ui/modal";
import { DocumentValidity } from "@/components/docs/document-validity";
import { esPdf } from "./datos";
import styles from "./documentos.module.css";

/** Un PDF se ve dentro; otro enlace se abre fuera; sin enlace, la vista previa en Markdown. */
export function VistaPreviaDocumento({ doc, onClose }: { doc?: ProjectDocItem; onClose: () => void }) {
  const url = doc?.github_url;
  return (
    <Modal isOpen={!!doc} title={doc?.title ?? "Vista previa"} onClose={onClose}>
      {doc && <DocumentValidity doc={doc} />}
      {url ? (
        esPdf(url) ? (
          <div>
            <iframe src={url} className={styles.visor} title={doc?.title} />
            <div className={styles.pieVisor}>
              <a className="button button-secondary button-sm" href={url} target="_blank" rel="noreferrer">
                <ExternalLink size={12} /> Abrir en nueva pestaña
              </a>
            </div>
          </div>
        ) : (
          <div className={styles.externo}>
            <p className={styles.externoTexto}>Este documento se abre en una aplicación externa.</p>
            <a className={`button button-primary ${styles.abrirExterno}`} href={url} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> Abrir documento
            </a>
          </div>
        )
      ) : doc?.preview_md?.trim() ? (
        <MarkdownSeguro markdown={doc.preview_md} />
      ) : (
        <div className="empty-state">Sin URL de acceso para este documento.</div>
      )}
    </Modal>
  );
}
