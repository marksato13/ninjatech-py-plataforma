import type { AvisoCliente, TipoAviso } from "@/lib/api";

export const TIPO_AVISO: Record<TipoAviso, string> = {
  cotizacion: "Cotización", orden: "Orden de trabajo", ticket: "Ticket", documento: "Documento", avance: "Avance del proyecto",
};

/** El servidor manda instantes UTC sin zona. */
export function instante(at: string): number {
  return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(at) ? at : `${at}Z`);
}

/** «ahora», «hace 5 min», «hace 3 h», «ayer» o el día en Lima (UTC-5), sin depender de la zona del equipo. */
export function cuando(at: string, ahora: number = Date.now()): string {
  const t = instante(at);
  const minutos = Math.floor((ahora - t) / 60_000);
  if (minutos < 1) return "ahora";
  if (minutos < 60) return `hace ${minutos} min`;
  if (minutos < 24 * 60) return `hace ${Math.floor(minutos / 60)} h`;
  const lima = (ms: number) => new Date(ms - 5 * 3_600_000);
  const dia = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dias = Math.round((dia(lima(ahora)) - dia(lima(t))) / 86_400_000);
  if (dias <= 1) return "ayer";
  const d = lima(t);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Lo sin leer primero; dentro de cada grupo, lo más reciente arriba. */
export function ordenar(items: AvisoCliente[]): AvisoCliente[] {
  return [...items].sort((a, b) => Number(a.read) - Number(b.read) || instante(b.at) - instante(a.at));
}

/** La cifra del globo de la campana. */
export const cifra = (n: number) => (n > 9 ? "9+" : String(n));
