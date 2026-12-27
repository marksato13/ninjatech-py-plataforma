import type { ReactNode } from "react";
import { FileText } from "lucide-react";

import type { ProjectDocItem } from "@/lib/api";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/query-state";

type Props = {
  cargando: boolean;
  /** Todos los documentos visibles, o `null` si no hay ninguna lista que mostrar. */
  docs: ProjectDocItem[] | null;
  filtrados: ProjectDocItem[];
  onQuitarFiltros: () => void;
  children: (doc: ProjectDocItem) => ReactNode;
};

/** Distingue cargando, sin documentos y sin resultados; un fallo lo avisa la página. */
export function ListaDocumentos({ cargando, docs, filtrados, onQuitarFiltros, children }: Props) {
  if (cargando) return <LoadingState>Cargando documentos…</LoadingState>;
  if (!docs) return null;
  if (docs.length === 0) return <EmptyState icon={FileText} title="Aún no hay documentos." />;
  if (filtrados.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="Ningún documento con estos filtros."
        description="Prueba con otro término o quita los filtros para ver todos los documentos disponibles."
        action={{ label: "Quitar filtros", onClick: onQuitarFiltros }}
      />
    );
  }
  return <div className="doc-grid">{filtrados.map(children)}</div>;
}
