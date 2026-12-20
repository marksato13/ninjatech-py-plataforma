import { z } from "zod";
import { downloadFile, request } from "./client";

export type Applicability = "applicable" | "not_applicable";
export type ImplementationStatus = "not_implemented" | "planned" | "partial" | "implemented";

export type ControlStatus = {
  control_id: number;
  code: string;
  parent_code: string;
  category: string;
  title: string;
  applicability: Applicability;
  implementation_status: ImplementationStatus;
  maturity_level: number;
  justification: string | null;
  responsible_user_id: number | null;
  responsible_user_name: string | null;
  target_date: string | null;
  updated_at: string | null;
};

export type SoaSummary = {
  client_id: number;
  framework: string;
  total_controls: number;
  applicable_controls: number;
  implemented_controls: number;
  compliance_percentage: number;
  controls: ControlStatus[];
};

export type ControlUpdate = Partial<Pick<ControlStatus,
  "applicability" | "implementation_status" | "maturity_level" | "justification"
>>;

export async function getComplianceSoa(clientId: number): Promise<SoaSummary> {
  const summary = await request<SoaSummary>(`/compliance/soa?client_id=${clientId}`);
  if (summary.client_id !== clientId || summary.controls.length !== summary.total_controls) {
    throw new Error("No se pudo confirmar la declaración completa del cliente.");
  }
  return summary;
}

export function updateControlStatus(clientId: number, controlId: number, changes: ControlUpdate) {
  return request<ControlStatus>(`/compliance/controls/${controlId}?client_id=${clientId}`, {
    method: "PUT",
    body: JSON.stringify(changes),
  });
}

const count = z.number().int().nonnegative();

const portalAccessEvidence = z.object({
  client_id: z.number().int().positive(),
  linked_profiles: count,
  enabled_accounts: count,
  disabled_accounts: count,
  events: z.object({ granted: count, revoked: count }).nullable(),
});

export async function getPortalAccessEvidence(clientId: number) {
  const data = portalAccessEvidence.parse(await request(`/compliance/evidence/portal-access?client_id=${clientId}`));
  if (data.client_id !== clientId || data.linked_profiles !== data.enabled_accounts + data.disabled_accounts) {
    throw new Error("No se pudo confirmar la evidencia de acceso al portal del cliente.");
  }
  return data;
}

const inventoryEvidence = z.object({
  client_id: z.number().int().positive(),
  total: count,
  with_owner: count,
  classified: count,
  distribution: z.object({ public: count, internal: count, confidential: count, restricted: count }),
  items: z.array(z.object({
    device_id: z.number().int().positive(),
    hostname: z.string(),
    has_owner: z.boolean(),
    data_classification: z.enum(["public", "internal", "confidential", "restricted"]).nullable(),
  })).max(100),
});

export type InventoryEvidence = z.infer<typeof inventoryEvidence>;

export async function getInventoryEvidence(clientId: number): Promise<InventoryEvidence> {
  const result = inventoryEvidence.parse(await request(`/compliance/evidence/devices?client_id=${clientId}`));
  const { total, classified, with_owner, distribution, items } = result;
  if (result.client_id !== clientId || classified > total || with_owner > total ||
      Object.values(distribution).reduce((sum, value) => sum + value, 0) !== classified ||
      items.length !== Math.min(total, 100) || new Set(items.map(item => item.device_id)).size !== items.length) {
    throw new Error("No se pudo confirmar la evidencia de inventario del cliente.");
  }
  return result;
}

const configurationEvidence = z.object({
  client_id: z.number().int().positive(),
  total_devices: count,
  with_configuration: count,
  with_valid_latest: count,
  comparable: count,
  changed: count,
  invalid_latest: count,
});

export async function getConfigurationEvidence(clientId: number) {
  const data = configurationEvidence.parse(await request(`/compliance/evidence/configurations?client_id=${clientId}`));
  if (data.client_id !== clientId || data.with_configuration > data.total_devices ||
      data.with_valid_latest + data.invalid_latest !== data.with_configuration ||
      data.comparable > data.with_valid_latest || data.changed > data.comparable) {
    throw new Error("No se pudo confirmar la evidencia de configuraciones del cliente.");
  }
  return data;
}

// El backend usa UTC también cuando la fecha ISO llega sin zona horaria.
const incidentDate = z.iso.datetime({ offset: true, local: true })
  .transform(value => /Z$|[+-]\d\d:\d\d$/.test(value) ? value : value + "Z");
const incidentEvidence = z.object({
  client_id: z.number().int().positive(),
  total: count,
  with_attention: count,
  items: z.array(z.object({
    ticket_id: z.number().int().positive(),
    status: z.enum(["open", "in_progress", "pending", "resolved", "closed"]),
    opened_at: incidentDate,
    first_attention_at: incidentDate.nullable(),
    attention_minutes: count.nullable(),
  }).refine(item => item.first_attention_at === null
    ? item.attention_minutes === null
    : item.attention_minutes !== null && Date.parse(item.first_attention_at) >= Date.parse(item.opened_at)
  )).max(100),
});

export async function getIncidentEvidence(clientId: number) {
  const result = incidentEvidence.parse(await request(`/compliance/evidence/incidents?client_id=${clientId}`));
  const { total, with_attention, items } = result;
  const shownWithAttention = items.filter(item => item.first_attention_at !== null).length;
  if (result.client_id !== clientId || items.length !== Math.min(total, 100) ||
      shownWithAttention > with_attention || items.length - shownWithAttention > total - with_attention ||
      new Set(items.map(item => item.ticket_id)).size !== items.length) {
    throw new Error("No se pudo confirmar la evidencia de tickets de seguridad del cliente.");
  }
  return result;
}

const findingEvidence = z.object({
  client_id: z.number().int().positive(),
  review_count: count,
  total: count,
  distribution: z.object({ critical: count, high: count, medium: count, low: count, info: count }),
});

export async function getFindingEvidence(clientId: number) {
  const result = findingEvidence.parse(await request(`/compliance/evidence/findings?client_id=${clientId}`));
  const sum = Object.values(result.distribution).reduce((total, value) => total + value, 0);
  if (result.client_id !== clientId || result.total !== sum || (!result.review_count && result.total > 0)) {
    throw new Error("No se pudo confirmar la evidencia de revisiones del cliente.");
  }
  return result;
}

/** 24-P3 · requisito 28: la SoA del cliente en XLSX, para entregar o auditar. */
export function exportComplianceSoaXlsx(clientId: number): Promise<void> {
  return downloadFile(`/compliance/soa/export-xlsx?client_id=${clientId}`, `soa-cliente-${clientId}.xlsx`);
}
