import type { ApplicationEventItem } from "@/lib/api";

export const ESTADOS = [
  { value: "new", label: "Nuevo" },
  { value: "screening", label: "Preselección" },
  { value: "interview", label: "Entrevista" },
  { value: "offer", label: "Oferta" },
  { value: "hired", label: "Contratado" },
  { value: "rejected", label: "Rechazado" },
  { value: "withdrawn", label: "Retirado" },
  { value: "on_hold", label: "En espera" },
];

export const RECOMENDACIONES = [
  { value: "approve", label: "Aprobar" },
  { value: "reject", label: "Rechazar" },
  { value: "hold", label: "En espera" },
];

export const ROLES_REVISOR = [
  { value: "reviewer", label: "Revisor" },
  { value: "interviewer", label: "Entrevistador" },
];

const EVENTOS: Record<string, string> = {
  candidate_notification: "Aviso al postulante", status_change: "Cambio de estado", assignment: "Asignación", unassignment: "Retirada de revisor",
  review: "Revisión", note: "Nota", attachment: "Adjunto",
};

function rotulo(opciones: { value: string; label: string }[], value: unknown, vacio: string) {
  if (typeof value !== "string" || !value) return vacio;
  return opciones.find((o) => o.value === value)?.label ?? value.replaceAll("_", " ");
}

export const textoEstado = (value: unknown) => rotulo(ESTADOS, value, "Sin estado");
export const textoRecomendacion = (value: unknown) => rotulo(RECOMENDACIONES, value, "Sin recomendación");
export const textoRol = (value: unknown) => rotulo(ROLES_REVISOR, value, "Sin rol");
export const textoEvento = (tipo: string) => EVENTOS[tipo] ?? tipo.replaceAll("_", " ");
export const textoPersona = (nombre: string | null | undefined, id: number) => nombre || `Usuario #${id}`;

function datosDe(evento: ApplicationEventItem): Record<string, unknown> {
  try {
    const datos: unknown = JSON.parse(evento.payload_json || "{}");
    return datos && typeof datos === "object" ? (datos as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function detalleEvento(evento: ApplicationEventItem) {
  const datos = datosDe(evento);
  const por = evento.actor_name ? ` por ${evento.actor_name}` : "";
  switch (evento.event_type) {
    case "candidate_notification":
      return `${textoEstado(datos.status)}: ${datos.result === "sent" ? "aceptado por el servidor de correo" : "envío no confirmado"}${evento.actor_name ? `. Lo pidió ${evento.actor_name}` : ""}`;
    case "status_change":
      return `De ${textoEstado(datos.from)} a ${textoEstado(datos.to)}${por}`;
    case "assignment":
      return `${evento.reviewer_name || "Revisor"} (${textoRol(datos.role)})${por}`;
    case "unassignment":
      return `${evento.reviewer_name || "Revisor"} deja de revisar (${textoRol(datos.role).toLowerCase()})${por}`;
    case "review":
      return `${datos.score ?? "?"}/5, ${textoRecomendacion(datos.recommendation)}${por}`;
    case "note":
      return `Nota interna${por}`;
    case "attachment":
      return `${typeof datos.file_type === "string" ? datos.file_type : "Archivo o enlace"}${por}`;
    default:
      return "Evento registrado";
  }
}
