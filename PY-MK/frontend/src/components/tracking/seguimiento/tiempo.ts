export function activityTime(iso: string, now: number) {
  const date = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : iso + "Z");
  const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000));
  if (minutes < 1) return "hace unos segundos";
  if (minutes < 60) return `hace ${minutes} min`;
  if (minutes < 1440) return `hace ${Math.floor(minutes / 60)} h`;
  return `hace ${Math.floor(minutes / 1440)} d`;
}

/** Día sin hora (AAAA-MM-DD). No pasa por Date: la zona horaria lo movería un día. */
export function dayLabel(day: string | null, fallback: string) {
  return day ? day.slice(0, 10).split("-").reverse().join("/") : fallback;
}
