import { z } from "zod";

import { AUDIT_FRAMEWORKS, AUDIT_STATUSES, AUDIT_TYPES, type Audit } from "@/lib/api/audits";

export const frameworks = {
  cobit_2019: "COBIT 2019", iso_27001: "ISO/IEC 27001", iso_19011: "ISO 19011", custom: "Marco propio",
};
export const auditTypes = {
  internal: "Interna", external: "Externa", certification: "Certificación", follow_up: "Seguimiento",
};
export const statuses = {
  planned: "Planificada", in_progress: "En curso", reporting: "En informe", closed: "Cerrada",
};

const selectedId = (message: string) => z.string().regex(/^[1-9]\d*$/, message).transform(Number);
const description = z.string().trim().transform(value => value || null);
const date = z.string().refine(value => !value || z.iso.date().safeParse(value).success,
  "Ingresa una fecha válida.").transform(value => value || null);

function orderedDates({ planned_start, planned_end }: { planned_start: string | null; planned_end: string | null }) {
  return !planned_start || !planned_end || planned_start <= planned_end;
}
const endBeforeStart = { path: ["planned_end"], message: "El fin debe ser igual o posterior al inicio." };

export const auditSchema = z.object({
  client_id: selectedId("Selecciona un cliente."),
  title: z.string().trim().min(1, "Escribe el título del encargo.").max(200, "Usa hasta 200 caracteres."),
  objective: description,
  scope: description,
  framework: z.enum(AUDIT_FRAMEWORKS, "Selecciona el marco de referencia."),
  audit_type: z.enum(AUDIT_TYPES, "Selecciona el tipo de auditoría."),
  lead_auditor_id: selectedId("Selecciona al auditor líder."),
  planned_start: date,
  planned_end: date,
}).refine(orderedDates, endBeforeStart);

export const auditEditSchema = z.object({
  title: auditSchema.shape.title,
  objective: description,
  scope: description,
  status: z.enum(AUDIT_STATUSES),
  lead_auditor_id: selectedId("Selecciona al auditor líder."),
  planned_start: date,
  planned_end: date,
}).refine(orderedDates, endBeforeStart);

export const initialFilters = { search: "", client: "", status: "", framework: "" };

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");
}

export function filterAudits(audits: Audit[], filters: typeof initialFilters) {
  const search = normalize(filters.search.trim());
  return audits.filter(audit =>
    (!filters.client || String(audit.client_id) === filters.client) &&
    (!filters.status || audit.status === filters.status) &&
    (!filters.framework || audit.framework === filters.framework) &&
    (!search || [audit.code, audit.title, audit.client_name, audit.lead_auditor_name]
      .some(text => text && normalize(text).includes(search))));
}
