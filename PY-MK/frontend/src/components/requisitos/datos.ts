import type { EstadoVersion, ProjectEvidence, RequisitoInput, TipoRequisito, VistaRequisitos } from "@/lib/api";

export type Modo = "equipo" | "cliente";

export const ESTADO: Record<EstadoVersion, { texto: string; clase: string }> = {
  borrador: { texto: "Borrador", clase: "badge-draft" },
  enviado: { texto: "Esperando respuesta", clase: "badge-pending" },
  aprobado: { texto: "Aprobada", clase: "badge-approved" },
  observado: { texto: "Observada", clase: "badge-rejected" },
};

export const TIPOS: { clave: TipoRequisito; grupo: string; uno: string }[] = [
  { clave: "funcional", grupo: "Qué hará el sistema", uno: "Función del sistema" },
  { clave: "no_funcional", grupo: "Cómo debe comportarse", uno: "Condición de calidad" },
  { clave: "regla", grupo: "Reglas del negocio", uno: "Regla del negocio" },
  { clave: "fuera", grupo: "Fuera de esta entrega", uno: "Fuera de esta entrega" },
];

export const VACIO: RequisitoInput = { kind: "funcional", title: "", detail: "", priority: "imprescindible", source_note: "" };

export function approvalMessage(vista: VistaRequisitos, mode: Modo, canRespond: boolean) {
  if (mode === "equipo" && vista.approval?.status === "unassigned") {
    return "Pendiente de designar al representante del cliente.";
  }
  if (vista.versions[0]?.status !== "enviado") {
    return mode === "equipo" && vista.approval?.status === "pending"
      ? "Envía una versión al representante para obtener la aprobación requerida."
      : null;
  }
  if (!vista.approval) return canRespond ? "Léelos y dinos si es lo que necesitas o qué cambiarías." : null;
  if (canRespond) return "Revisa esta versión. Puedes aprobarla o pedir cambios.";
  return mode === "equipo"
    ? "Esperando la respuesta del representante del cliente en el portal."
    : "Solo el representante designado para este proyecto puede responder.";
}

/** Evidencias por código de requisito. */
export function evidenciasPorCodigo(items: ProjectEvidence[]) {
  const porCodigo = new Map<string, ProjectEvidence[]>();
  for (const item of items) {
    if (!item.requirement_code) continue;
    porCodigo.set(item.requirement_code, [...(porCodigo.get(item.requirement_code) ?? []), item]);
  }
  return porCodigo;
}
