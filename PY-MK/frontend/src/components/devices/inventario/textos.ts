import type { DeviceCriticality, DeviceDataClassification, DeviceItem } from "@/lib/api";

export const TIPOS: Record<string, string> = {
  firewall: "Firewall", switch: "Switch", server: "Servidor", endpoint: "Equipo de usuario",
  router: "Router", ap: "Punto de acceso", camera: "Cámara", other: "Otro",
};

export const CRITICIDADES: Record<DeviceCriticality, string> = {
  low: "Baja", medium: "Media", high: "Alta", critical: "Crítica",
};

export const CLASIFICACIONES: Record<DeviceDataClassification, string> = {
  public: "Pública", internal: "Interna", confidential: "Confidencial", restricted: "Restringida",
};

/** Los que se eligen a mano. «Retirado» tiene su propio botón y los conectores escriben otros. */
export const ESTADOS_EDITABLES = ["active", "maintenance", "pending_review", "offline"];

const DE_BAJA = ["retired", "decommissioned", "inactive"];

export const estaDeBaja = (estado: string) => DE_BAJA.includes(estado);
export const tipoDe = (equipo: DeviceItem) => equipo.device_type || "other";

/** Un valor que no está en la lista se muestra tal cual, en vez de romper la pantalla o desaparecer. */
export const texto = (opciones: Record<string, string>, valor: string) => opciones[valor] ?? valor;

export function claseEstado(estado: string): string {
  if (["active", "healthy", "up", "online"].includes(estado)) return "badge-active";
  if (["pending_review", "maintenance", "warning"].includes(estado)) return "badge-pending";
  return estado === "offline" ? "badge-rejected" : "badge-archived";
}

/** Un día pactado, sin hora: no pasa por zonas horarias. */
export const dia = (iso: string) => iso.split("-").reverse().join("/");
