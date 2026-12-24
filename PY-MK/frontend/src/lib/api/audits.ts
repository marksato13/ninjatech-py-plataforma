import { downloadFile, request } from "./client";

export const AUDIT_FRAMEWORKS = ["cobit_2019", "iso_27001", "iso_19011", "custom"] as const;
export const AUDIT_STATUSES = ["planned", "in_progress", "reporting", "closed"] as const;
export const AUDIT_TYPES = ["internal", "external", "certification", "follow_up"] as const;

export type AuditCreate = {
  client_id: number;
  title: string;
  objective: string | null;
  scope: string | null;
  framework: typeof AUDIT_FRAMEWORKS[number];
  audit_type: typeof AUDIT_TYPES[number];
  lead_auditor_id: number;
  planned_start: string | null;
  planned_end: string | null;
};

export type Audit = AuditCreate & {
  id: number;
  code: string;
  client_name: string | null;
  lead_auditor_name: string | null;
  status: typeof AUDIT_STATUSES[number];
};

export function getAudits() {
  return request<Audit[]>("/audits/");
}

export function createAudit(payload: AuditCreate) {
  return request<Audit>("/audits/", { method: "POST", body: JSON.stringify(payload) });
}

export type AuditUpdate = Pick<Audit, "title" | "objective" | "scope" | "status" | "lead_auditor_id" | "planned_start" | "planned_end">;

export function updateAudit(id: number, changes: Partial<AuditUpdate>) {
  return request<Audit>(`/audits/${id}`, { method: "PUT", body: JSON.stringify(changes) });
}

export function downloadAuditPlan(audit: Pick<Audit, "id" | "code">) {
  return downloadFile(`/audits/${audit.id}/plan-pdf`, `plan_${audit.code}.pdf`);
}

// 26-P2 · programa de trabajo sobre objetivos COBIT 2019.
export const PROGRAM_RESULTS = ["not_tested", "effective", "partially_effective", "ineffective"] as const;
export type ProgramResult = typeof PROGRAM_RESULTS[number];

export type CobitObjective = { code: string; domain: string; domain_name: string; title: string };

export type ProgramItem = {
  id: number;
  audit_id: number;
  objective_code: string;
  objective_title: string;
  procedure: string;
  assigned_to: number | null;
  assigned_to_name: string | null;
  result: ProgramResult;
  maturity_level: number | null;
  notes: string | null;
  tested_at: string | null;
};

export type ProgramSummary = {
  audit_id: number;
  total: number;
  tested: number;
  progress_percentage: number;
  by_result: Record<ProgramResult, number>;
  items: ProgramItem[];
};

export function getCobitObjectives() {
  return request<CobitObjective[]>("/audits/cobit-objectives");
}

export function getAuditProgram(auditId: number) {
  return request<ProgramSummary>(`/audits/${auditId}/program`);
}

export function addProgramItem(auditId: number, payload: { objective_code: string; procedure: string; assigned_to?: number | null }) {
  return request<ProgramSummary>(`/audits/${auditId}/program`, { method: "POST", body: JSON.stringify(payload) });
}

export function updateProgramItem(
  auditId: number,
  itemId: number,
  changes: Partial<Pick<ProgramItem, "procedure" | "assigned_to" | "result" | "maturity_level" | "notes">>,
) {
  return request<ProgramSummary>(`/audits/${auditId}/program/${itemId}`, { method: "PATCH", body: JSON.stringify(changes) });
}

export function removeProgramItem(auditId: number, itemId: number) {
  return request<ProgramSummary>(`/audits/${auditId}/program/${itemId}`, { method: "DELETE" });
}
