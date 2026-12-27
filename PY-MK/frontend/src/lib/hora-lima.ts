/**
 * Hora de Lima en campos `datetime-local`. El navegador los interpreta en la zona del equipo;
 * estas funciones los leen y escriben siempre en Lima, que no cambia de hora: UTC−5 todo el año.
 * El servidor guarda UTC sin zona.
 */
const DESFASE_MS = 5 * 3600_000;

/** «AAAA-MM-DDTHH:MM» en hora de Lima → UTC sin zona. Vacío o no válido → `null`. */
export function limaAUtc(local: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local ?? "");
  if (!m) return null;
  const [y, mes, d, h, min] = m.slice(1).map(Number);
  return new Date(Date.UTC(y, mes - 1, d, h, min) + DESFASE_MS).toISOString().slice(0, 19);
}

/** UTC del servidor (con o sin zona) → «AAAA-MM-DDTHH:MM» en hora de Lima, para el campo. */
export function utcALima(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(t) ? "" : new Date(t - DESFASE_MS).toISOString().slice(0, 16);
}
