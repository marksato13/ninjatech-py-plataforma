import type { DeviceItem } from "@/lib/api";

export type FiltrosInventario = { tipo: string; estado: string; sede: string };

export const SIN_FILTROS: FiltrosInventario = { tipo: "", estado: "", sede: "" };

export function hayFiltros(filtros: FiltrosInventario) {
  return Object.values(filtros).some(Boolean);
}

/** Agrupa los tipos que manda el servidor en nombres que el cliente reconoce. */
export function typeKey(deviceType?: string | null): string {
  const lower = (deviceType ?? "").toLowerCase();
  if (lower.includes("firewall")) return "Firewall";
  if (lower.includes("server")) return "Servidor";
  if (lower.includes("switch")) return "Switch";
  if (lower.includes("endpoint") || lower.includes("pc") || lower.includes("laptop")) return "Equipo de usuario";
  if (lower.includes("printer")) return "Impresora";
  return deviceType || "Otro";
}

export type FamiliaIcono = "firewall" | "server" | "switch" | "endpoint";

export function familiaIcono(deviceType?: string | null): FamiliaIcono {
  const key = (deviceType ?? "").toLowerCase();
  for (const familia of ["firewall", "server", "switch", "endpoint"] as const) {
    if (key.includes(familia)) return familia;
  }
  return "server";
}

/** Todo lo que resume el inventario, en una pasada. */
export function resumir(devices: DeviceItem[]) {
  let active = 0, pending = 0, retired = 0;
  const byType: Record<string, number> = {};
  for (const d of devices) {
    if (d.status === "active") active++;
    if (d.status === "pending_review") pending++;
    if (d.status === "retired") retired++;
    const t = typeKey(d.device_type);
    byType[t] = (byType[t] ?? 0) + 1;
  }
  return {
    kpis: { total: devices.length, active, pending, retired },
    byType,
    typeOptions: Object.keys(byType).sort(),
    statusOptions: [...new Set(devices.map((d) => d.status))].sort(),
  };
}

export function filtrar(devices: DeviceItem[], filtros: FiltrosInventario) {
  return devices.filter((d) => {
    if (filtros.estado && d.status !== filtros.estado) return false;
    if (filtros.tipo && typeKey(d.device_type) !== filtros.tipo) return false;
    return true;
  });
}
