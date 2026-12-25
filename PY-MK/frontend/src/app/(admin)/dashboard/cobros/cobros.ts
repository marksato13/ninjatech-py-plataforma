import type { Cobro, Moneda } from "@/lib/api";

export type Vista = "abiertos" | "vencidos" | "proximos" | "sin-fecha" | "pagados";

/** `limite` es el último día que cuenta como próximo. Lo vencido lo decide el servidor, con el día de Lima. */
export function enVista(c: Cobro, vista: Vista, limite: string): boolean {
  if (c.status === "paid") return vista === "pagados";
  if (vista === "abiertos") return true;
  if (vista === "vencidos") return c.overdue;
  if (vista === "sin-fecha") return !c.due_date;
  return vista === "proximos" && !c.overdue && c.due_date !== null && c.due_date <= limite;
}

/** Suma por moneda, en céntimos para no arrastrar decimales. Soles y dólares no se mezclan. */
export function sumas(cobros: readonly Cobro[]): { moneda: Moneda; total: number }[] {
  const centimos = new Map<Moneda, number>();
  for (const c of cobros) centimos.set(c.currency, (centimos.get(c.currency) ?? 0) + Math.round(Number(c.amount) * 100));
  return [...centimos].sort(([a], [b]) => a.localeCompare(b)).map(([moneda, n]) => ({ moneda, total: n / 100 }));
}

/** Lo pendiente llega ordenado por vencimiento; lo pagado se lee al revés, lo último primero. */
export function ordenados(cobros: readonly Cobro[], vista: Vista): Cobro[] {
  return vista === "pagados"
    ? [...cobros].sort((a, b) => (b.paid_at ?? "").localeCompare(a.paid_at ?? ""))
    : [...cobros];
}

const dias = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);

/** Cuánto falta o cuánto pasó, para decidir a quién escribir primero. */
export function plazo(c: Cobro, hoy: string): string | null {
  if (c.status === "paid" || !c.due_date) return null;
  const n = dias(hoy, c.due_date);
  if (n === 0) return "Vence hoy";
  const cuantos = `${Math.abs(n)} ${Math.abs(n) === 1 ? "día" : "días"}`;
  return n < 0 ? `Venció hace ${cuantos}` : `Vence en ${cuantos}`;
}

/** El servidor guarda la hora en UTC; aquí basta el día de Lima. */
export const diaDePago = (paidAt: string) =>
  new Date(Date.parse(`${paidAt.slice(0, 19)}Z`) - 5 * 3600_000).toISOString().slice(0, 10);

/** Clientes que tienen algún pago, por nombre. */
export function clientesDe(cobros: readonly Cobro[]): [string, string][] {
  const nombres = new Map(cobros.map((c) => [String(c.client_id ?? 0), c.client_name ?? "Sin cliente"]));
  return [...nombres].sort(([, a], [, b]) => a.localeCompare(b, "es"));
}
