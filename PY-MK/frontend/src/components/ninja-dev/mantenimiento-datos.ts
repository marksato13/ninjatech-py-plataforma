import { fechaHora } from "@/components/portal/etiquetas";
import type { MaintenancePolicy, MaintenanceReport, MaintenanceTicket } from "@/lib/api/maintenance";

export const PLANS = { esencial: "Esencial", operativo: "Operativo", dedicado: "Dedicado" };
export const PRIORITIES = { critical: "Crítica", high: "Alta", medium: "Media", low: "Baja" };
export const SLA = {
  on_time: "A tiempo", late: "Fuera de plazo", pending: "En plazo", excluded: "Fuera de cobertura",
  unconfigured: "Sin acuerdo", previous: "Mes anterior",
};
export const OVERAGE = { approve: "Pedir aprobación", reschedule: "Reprogramar" };

export function priority(value: string) {
  return PRIORITIES[value as keyof typeof PRIORITIES] ?? value;
}

export function duration(minutes: number | null) {
  if (minutes == null) return "Sin definir";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return !rest ? `${hours} h` : hours ? `${hours} h ${rest} min` : `${rest} min`;
}

export function scope(row: MaintenanceTicket) {
  return row.kind === "cambio" ? "Cambio" : row.warranty ? "Incidencia en garantía" : "Incidencia";
}

export function terms(p: MaintenancePolicy) {
  return [
    `Garantía ${p.include_warranty ? "incluida" : "excluida"}`,
    `cambios ${p.include_changes ? "incluidos" : "excluidos"}`,
    `exceso por ${p.overage === "approve" ? "aprobar" : "reprogramar"}`,
  ].join(" · ");
}

// El título del ticket puede venir del cliente. Evitar fórmulas y saltos al abrir en Excel.
function cell(value: string | number) {
  const text = String(value).replace(/[\r\n\t]+/g, " ").trim();
  return `"${/^[=+@-]/.test(text) ? "'" : ""}${text.replaceAll('"', '""')}"`;
}

export function maintenanceCsv(id: number, report: MaintenanceReport) {
  const p = report.policy;
  const rows = [
    ["Sistema", "Mes de Lima", "Plan", "Versión", "Horas incluidas", "Minutos usados", "Minutos excluidos", "Minutos libres", "Minutos en exceso"],
    [id, report.month, p ? PLANS[p.plan] : "Sin acuerdo", report.revision, p?.included_hours ?? "", report.used_minutes, report.excluded_minutes, report.remaining_minutes ?? "", report.excess_minutes ?? ""],
    ...(p ? [
      ["Crítica (h)", "Alta (h)", "Media (h)", "Baja (h)", "Condiciones", "Días sin atención"],
      [p.critical, p.high, p.medium, p.low, terms(p), p.holidays.join(", ")],
    ] : []),
    ["Ticket", "Asunto", "Tipo", "Prioridad", "Minutos", "Consume horas", "Apertura (Lima)", "Plazo (Lima)", "Primera respuesta (Lima)", "SLA"],
    ...report.tickets.map((t) => [
      t.id, t.title, scope(t), priority(t.priority), t.minutes, t.counted ? "Sí" : "No",
      fechaHora(t.opened_at), fechaHora(t.due_at), fechaHora(t.first_response_at), SLA[t.sla],
    ]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(cell).join(";")).join("\r\n");
}

export function downloadReport(id: number, report: MaintenanceReport) {
  const a = document.createElement("a");
  a.download = `mantenimiento-${id}-${report.month}.csv`;
  a.href = URL.createObjectURL(new Blob([maintenanceCsv(id, report)], { type: "text/csv;charset=utf-8" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
