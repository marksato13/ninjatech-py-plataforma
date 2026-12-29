import type { Installment, Line } from "@/lib/api/estimates";
import type { Moneda } from "@/lib/api/payments";

export function estimateAccess(role?: string, projects?: string, quotes?: string) {
  if (role === "collaborator" && projects === "write") return "hours";
  if (role !== "admin" && role !== "super_admin") return null;
  if (projects === "write" && quotes === "write") return "edit";
  return [projects, quotes].every((level) => level === "read" || level === "write") ? "view" : null;
}

export function money(amount: string | number, currency: Moneda) {
  return new Intl.NumberFormat("es-PE", { style: "currency", currency }).format(Number(amount));
}

// Aritmética decimal en céntimos. Se redondea por concepto, igual que en el servidor.
function hundredths(input: string) {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(input)) return null;
  const [whole, decimals = ""] = input.split(".");
  return BigInt(whole + decimals.padEnd(2, "0"));
}

export function lineCost(item: Line) {
  const qty = hundredths(item.hours);
  const price = hundredths(item.unit_cost);
  const risk = hundredths(item.risk_percent);
  if (!qty || !price || risk === null || risk > BigInt(10000)) return null;
  const cents = (qty * price * (BigInt(10000) + risk) + BigInt(500000)) / BigInt(1000000);
  return cents > BigInt(0) && cents <= BigInt(999999999999) ? Number(cents) : null;
}

export function splitPlan(amount: string, rows: Installment[]) {
  const cents = hundredths(amount);
  if (!cents || rows.length === 0) return null;
  let remaining = cents;
  let total = BigInt(0);
  const results: number[] = [];
  for (const [index, row] of rows.entries()) {
    const percent = hundredths(row.percent);
    if (!percent || percent > BigInt(10000)) return null;
    total += percent;
    const value = index === rows.length - 1 ? remaining : (cents * percent + BigInt(5000)) / BigInt(10000);
    if (value <= BigInt(0)) return null;
    remaining -= value;
    results.push(Number(value) / 100);
  }
  return total === BigInt(10000) ? results : null;
}
