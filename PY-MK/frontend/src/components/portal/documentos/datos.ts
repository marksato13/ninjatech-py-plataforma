import type { getMe, ProjectDocItem } from "@/lib/api";
import { ApiError } from "@/lib/session-expired";

export type PortalDocumentsData = {
  me: Awaited<ReturnType<typeof getMe>>;
  docsData: ProjectDocItem[];
};

export type FiltrosDocumentos = { texto: string; proyecto: string; tipo: string; vigencia: string };

export const SIN_FILTROS: FiltrosDocumentos = { texto: "", proyecto: "", tipo: "", vigencia: "" };

export type BorradorDocumento = {
  projectId: string;
  docTypeId: string;
  title: string;
  expiry: string;
  summary: string;
  github: string;
  preview: string;
  visibility: string;
  status: string;
};

export const BORRADOR_VACIO: BorradorDocumento = {
  projectId: "",
  docTypeId: "",
  title: "",
  expiry: "",
  summary: "",
  github: "",
  preview: "",
  visibility: "internal",
  status: "draft",
};

export function borradorDe(doc: ProjectDocItem): BorradorDocumento {
  return {
    projectId: String(doc.project_id),
    docTypeId: String(doc.doc_type_id),
    title: doc.title,
    expiry: doc.expires_on ?? "",
    summary: doc.summary || "",
    github: doc.github_url || "",
    preview: doc.preview_md || "",
    visibility: doc.visibility,
    status: doc.status,
  };
}

/** Un corte o un fallo del servidor que puede arreglarse solo al reintentar. */
export function isTransient(error: unknown) {
  return error instanceof TypeError || (error instanceof ApiError &&
    (error.status === 408 || error.status === 429 || error.status >= 500));
}

export function hayFiltros(filtros: FiltrosDocumentos) {
  return Object.values(filtros).some(Boolean);
}

export function filtrarDocumentos(docs: ProjectDocItem[], filtros: FiltrosDocumentos) {
  const query = filtros.texto.trim().toLowerCase();
  return docs.filter((doc) => {
    if (filtros.proyecto && doc.project_id !== Number(filtros.proyecto)) return false;
    if (filtros.vigencia === "expired" && !doc.expired) return false;
    if (filtros.vigencia === "current" && doc.expired) return false;
    if (filtros.tipo && doc.doc_type_id !== Number(filtros.tipo)) return false;
    return !query || [doc.title, doc.summary, doc.preview_md].some(
      (text) => text?.toLowerCase().includes(query),
    );
  });
}

export type ClaseArchivo = "hoja" | "pdf" | "texto" | "otro";

export function claseArchivo(typeName: string, url?: string | null): ClaseArchivo {
  const lower = (typeName + " " + (url ?? "")).toLowerCase();
  if (lower.includes("xlsx") || lower.includes("excel") || lower.includes("hoja")) return "hoja";
  if (lower.includes("pdf") || lower.includes("reporte") || lower.includes("contrato") || lower.includes("sla") || lower.includes("acta")) return "pdf";
  if (lower.includes("word") || lower.includes("manual") || lower.includes("runbook") || lower.includes("procedimiento")) return "texto";
  return "otro";
}

export function esPdf(url?: string | null) {
  return (url ?? "").toLowerCase().includes(".pdf");
}

const STATUS_BADGE: Record<string, { cls: string; label: string }> = {
  active: { cls: "badge-active", label: "Activo" },
  draft: { cls: "badge-pending", label: "Borrador" },
  archived: { cls: "badge-archived", label: "Archivado" },
};

export function insigniaEstado(doc: ProjectDocItem) {
  if (doc.expired) return { cls: "badge-rejected", label: "Vencido" };
  return STATUS_BADGE[doc.status.toLowerCase()] ?? { cls: "badge-draft", label: doc.status };
}
