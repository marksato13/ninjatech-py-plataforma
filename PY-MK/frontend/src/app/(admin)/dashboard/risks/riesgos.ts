import { isHighRisk, score } from "@/components/dashboard/inicio/gestion";
import type { RiskItem } from "@/lib/api";

export type Filtro = "abiertos" | "altos" | "sin-decidir" | "revision" | "cerrados";

export const FILTROS: readonly [Filtro, string][] = [
  ["abiertos", "Abiertos"], ["altos", "Altos y críticos"], ["sin-decidir", "Sin tratamiento"],
  ["revision", "Revisión vencida"], ["cerrados", "Cerrados"],
];

/** Un riesgo aceptado sigue abierto: solo sale de la lista al cerrarlo, igual que en Inicio. */
export function enFiltro(risk: RiskItem, filtro: Filtro): boolean {
  if (filtro === "cerrados") return risk.status === "closed";
  if (risk.status === "closed") return false;
  if (filtro === "altos") return isHighRisk(risk);
  if (filtro === "sin-decidir") return !risk.treatment;
  if (filtro === "revision") return risk.review_overdue;
  return true;
}

/** Primero el puntaje vigente más alto (residual si existe); a igual puntaje, la revisión vencida. */
export function ordenados(risks: readonly RiskItem[]): RiskItem[] {
  return [...risks].sort((a, b) => score(b) - score(a)
    || Number(b.review_overdue) - Number(a.review_overdue)
    || a.title.localeCompare(b.title, "es"));
}
