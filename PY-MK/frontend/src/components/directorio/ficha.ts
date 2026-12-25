import type { CollaboratorProfile, DashboardUser, UserCertificationItem } from "@/lib/api";

/** Lo que necesita cada fila o tarjeta, ya resuelto. */
export type PersonaDirectorio = {
  profile: CollaboratorProfile;
  user?: DashboardUser;
  name: string;
  skills: string[];
  certificates: UserCertificationItem[];
  canEdit: boolean;
};

export const DISPONIBILIDADES = [
  ["available", "Disponible"],
  ["busy", "Ocupado"],
  ["partial", "Parcial"],
  ["off", "No disponible"],
] as const;
export const SENIORITIES = ["Junior", "Mid", "Senior", "Lead", "Principal"];
export const AREAS = ["Operaciones", "Comercial", "Administración", "Tecnología", "Seguridad"];

export function availLabel(status?: string | null) {
  const clave = (status ?? "").toLowerCase();
  return DISPONIBILIDADES.find(([valor]) => valor === clave)?.[1] ?? (status || "Sin estado");
}

export function parseSkills(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
}

/** Un valor guardado que no está en la lista se ofrece igual: si no, el campo parecería vacío. */
export function conActual(opciones: string[], actual: string) {
  return actual && !opciones.includes(actual) ? [actual, ...opciones] : opciones;
}
