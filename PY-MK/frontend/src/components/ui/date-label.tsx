const stamp = new Intl.DateTimeFormat("es-PE", {
  day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Lima",
});

export function DateLabel({ value, fallback = "—" }: { value?: string | null; fallback?: string }) {
  // El servidor manda UTC sin zona; leído tal cual, el navegador lo toma por hora local.
  const date = new Date(value && /T[\d:.]+$/.test(value) ? `${value}Z` : value ?? "");
  if (Number.isNaN(date.getTime())) return <>{fallback}</>;
  return <time dateTime={date.toISOString()} title={date.toLocaleString("es-PE", { timeZone: "America/Lima" })}>{stamp.format(date)}</time>;
}
