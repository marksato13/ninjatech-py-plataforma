import type { IntegrationItem } from "@/lib/api";

type Estado = { label: string; badge: string; color: string };

// Valores que escribe el servidor: pending al crear, connected/error al recoger
// datos y risk con la licencia vencida. active solo viene de datos antiguos.
const ESTADOS: Record<string, Estado> = {
  active: { label: "Activa", badge: "badge-active", color: "var(--success)" },
  connected: { label: "Conectada", badge: "badge-active", color: "var(--success)" },
  pending: { label: "Pendiente", badge: "badge-pending", color: "var(--warning)" },
  error: { label: "Con error", badge: "badge-rejected", color: "var(--danger)" },
  risk: { label: "En riesgo", badge: "badge-rejected", color: "var(--danger)" },
};

export function estadoConsola(item: Pick<IntegrationItem, "status" | "effective_status" | "is_license_expired">): Estado {
  if (item.is_license_expired) return { label: "Licencia vencida", badge: "badge-rejected", color: "var(--danger)" };
  const valor = item.effective_status || item.status;
  return ESTADOS[valor] ?? { label: valor || "Sin estado", badge: "badge-draft", color: "var(--muted)" };
}

export function consolaConectada(item: IntegrationItem): boolean {
  return !item.is_license_expired && ["active", "connected"].includes(item.effective_status || item.status);
}

const LIMA = "America/Lima";
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
const SIN_ZONA = /^(\d{4})-(\d{2})-(\d{2})T[\d:.]+$/;
const diaLima = new Intl.DateTimeFormat("en-CA", { timeZone: LIMA, year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * El día de calendario que corresponde a un valor, como `AAAA-MM-DD`:
 * - un día sin hora (`2026-12-26`, la licencia) es ese día en todas partes;
 * - una fecha y hora sin zona (`2026-12-24T22:00`, una revisión) es la hora que se escribió
 *   en el formulario: también se toma su día tal cual;
 * - un instante con zona (`…Z`, `…-05:00`) se pasa a Lima.
 * Ninguno depende de la zona del equipo que mira la pantalla.
 */
function diaDe(iso: string): string | null {
  const escrito = DIA.exec(iso) ?? SIN_ZONA.exec(iso);
  if (escrito) return `${escrito[1]}-${escrito[2]}-${escrito[3]}`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : diaLima.format(d);
}

/** Hoy en Lima, como `AAAA-MM-DD`. */
export function hoyEnLima(ahora: Date = new Date()): string {
  return diaLima.format(ahora);
}

export function fechaCorta(iso?: string | null): string {
  if (!iso) return "—";
  const dia = diaDe(iso);
  if (!dia) return iso;
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

/** Días de calendario de Lima hasta la fecha; negativo si ya pasó. */
export function diasHasta(iso: string, ahora: Date = new Date()): number {
  const dia = diaDe(iso);
  if (!dia) return Number.NaN;
  const ms = (texto: string) => Date.UTC(Number(texto.slice(0, 4)), Number(texto.slice(5, 7)) - 1, Number(texto.slice(8, 10)));
  return Math.round((ms(dia) - ms(hoyEnLima(ahora))) / 86400000);
}

const dias = (n: number) => `${n} día${n === 1 ? "" : "s"}`;

export function textoLicencia(iso?: string | null): { label: string; color: string } {
  if (!iso) return { label: "Sin fecha de vencimiento", color: "var(--muted)" };
  const n = diasHasta(iso);
  if (n < 0) return { label: `Venció hace ${dias(-n)}`, color: "var(--danger)" };
  if (n === 0) return { label: "Vence hoy", color: "var(--warning)" };
  return { label: `Vence en ${dias(n)}`, color: n <= 30 ? "var(--warning)" : "var(--success)" };
}

export function textoHace(n: number): string {
  return n <= 0 ? "hoy" : n === 1 ? "ayer" : `hace ${dias(n)}`;
}
