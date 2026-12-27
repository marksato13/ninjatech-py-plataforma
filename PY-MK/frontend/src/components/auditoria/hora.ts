/**
 * Hora de un evento de auditoría. En Auditoría la hora exacta es la prueba, así que va
 * con segundos y siempre en hora de Lima, sea cual sea la zona del equipo que mira.
 * El servidor manda UTC sin zona (`2026-12-26T02:00:05`): leído tal cual, el navegador
 * lo tomaría por hora local.
 */
const formato = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function instanteUtc(iso?: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(/T[\d:.]+$/.test(iso) ? `${iso}Z` : iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** «25/12/2026 21:00:05» en hora de Lima, o «—» si no hay hora. */
export function horaAuditoria(iso?: string | null): string {
  const d = instanteUtc(iso);
  return d ? formato.format(d).replace(",", "") : "—";
}
