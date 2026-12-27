import type { DashboardUser, DeviceItem, SecurityReviewItem } from "@/lib/api";
import { diasHasta } from "@/lib/consolas";

/** Color con que se pinta una cifra o un icono de la ficha. */
export type Tono = "ok" | "aviso" | "mal" | "apagado" | "marca" | "seguridad" | "texto";

export const ENTORNOS = [
  { value: "prod", label: "Producción" },
  { value: "dev", label: "Desarrollo" },
  { value: "lab", label: "Laboratorio" },
];

/** Más días que esto sin revisar y la ficha pide programar otra revisión. */
export const DIAS_SIN_REVISION = 90;

export function resumenEquipos(equipos: DeviceItem[]) {
  return {
    total: equipos.length,
    activos: equipos.filter((d) => d.status === "active").length,
    pendientes: equipos.filter((d) => d.status === "pending_review").length,
    retirados: equipos.filter((d) => d.status === "retired").length,
  };
}

/** Días desde la última revisión ejecutada; null si ninguna se ejecutó. */
export function diasDesdeRevision(revisiones: SecurityReviewItem[]): number | null {
  const ejecutadas = revisiones.filter((r) => r.executed_at);
  if (ejecutadas.length === 0) return null;
  const ultima = ejecutadas.reduce((a, b) => ((a.executed_at ?? "") > (b.executed_at ?? "") ? a : b));
  return -diasHasta(ultima.executed_at as string);
}

/** `textoLicencia` devuelve una variable de color; la ficha la pinta con su clase. */
export function tonoDeColor(color: string): Tono {
  if (color.includes("--danger")) return "mal";
  if (color.includes("--warning")) return "aviso";
  if (color.includes("--success")) return "ok";
  return "apagado";
}

/** El nombre del revisor. Sin la lista del equipo, se dice el número y no se inventa. */
export function nombreUsuario(usuarios: DashboardUser[], id?: number | null) {
  if (!id) return "Sin asignar";
  return usuarios.find((u) => u.id === id)?.full_name || `Usuario ${id}`;
}

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
