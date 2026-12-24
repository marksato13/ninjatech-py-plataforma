import { z } from "zod";
import { request } from "./client";

const thresholdMessage = "Ingresa un número entero de 1 a 25.";
const thresholdValue = z.number({ error: thresholdMessage }).int(thresholdMessage).min(1, thresholdMessage).max(25, thresholdMessage);
export const riskThresholdSchema = z.object({ threshold: thresholdValue });
export type RiskThresholdInput = z.infer<typeof riskThresholdSchema>;

function thresholdResponse(clientId: number) {
  return z.object({ client_id: z.literal(clientId), threshold: thresholdValue.nullable() });
}

export async function getRiskThreshold(clientId: number) {
  const data = await request<unknown>(`/risks/clients/${clientId}/threshold`);
  return thresholdResponse(clientId).parse(data);
}

export async function updateRiskThreshold(clientId: number, input: RiskThresholdInput) {
  const data = await request<unknown>(`/risks/clients/${clientId}/threshold`, {
    method: "PUT",
    body: JSON.stringify(riskThresholdSchema.parse(input)),
  });
  const saved = thresholdResponse(clientId).parse(data);
  if (saved.threshold !== input.threshold) throw new Error("El servidor no confirmó el umbral.");
  return saved;
}

export type RiskCatalogItem = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  category: string;
  is_global: boolean;
};

export type RiskAsset = {
  id: number;
  client_id: number;
  device_id: number | null;
  name: string;
  asset_type: string;
  confidentiality: number;
  integrity: number;
  availability: number;
  business_value: number;
  owner_user_id: number | null;
  created_at: string;
  updated_at: string;
};

export type RiskAssetCreatePayload = Omit<RiskAsset, "id" | "business_value" | "created_at" | "updated_at" | "device_id" | "owner_user_id"> & {
  device_id?: number | null;
  owner_user_id?: number | null;
};

export type RiskItem = {
  id: number;
  client_id: number;
  asset_id: number;
  title: string;
  description: string | null;
  threat: string | null;
  vulnerability: string | null;
  likelihood: number;
  impact: number;
  inherent_score: number;
  treatment: string | null;
  residual_likelihood: number | null;
  residual_impact: number | null;
  residual_score: number | null;
  status: string;
  owner_user_id: number | null;
  review_date: string | null;
  created_at: string;
  updated_at: string;
  threats: RiskCatalogItem[];
  vulnerabilities: RiskCatalogItem[];
  // 25-P3
  controls: RiskControl[];
  acceptance_justification: string | null;
  accepted_by_user_id: number | null;
  accepted_at: string | null;
  inconsistencies: string[];
  review_overdue: boolean;
};

export type RiskControlStatus = "planned" | "in_progress" | "implemented";

export type RiskControl = {
  id: number;
  control_id: number;
  control_code: string;
  control_title: string;
  owner_user_id: number | null;
  due_date: string | null;
  status: RiskControlStatus;
};

export type RiskTreatmentChanges = Partial<Pick<RiskItem, "treatment" | "status" | "owner_user_id" | "review_date">>;

export type RiskCreatePayload = {
  client_id: number;
  asset_id: number;
  title: string;
  likelihood: number;
  impact: number;
  threat_ids?: number[];
  vulnerability_ids?: number[];
};

export type HeatmapCell = { likelihood: number; impact: number; risks: RiskItem[] };

export const getRiskAssets = (clientId?: number) =>
  request<RiskAsset[]>(`/risks/assets${clientId ? `?client_id=${clientId}` : ""}`);
export const createRiskAsset = (payload: RiskAssetCreatePayload) =>
  request<RiskAsset>("/risks/assets", { method: "POST", body: JSON.stringify(payload) });

export const updateRiskAsset = (id: number, changes: Partial<Omit<RiskAssetCreatePayload, "client_id">>) =>
  request<RiskAsset>(`/risks/assets/${id}`, { method: "PUT", body: JSON.stringify(changes) });
export const deleteRiskAsset = (id: number) =>
  request<void>(`/risks/assets/${id}`, { method: "DELETE" });

export const getRisks = (clientId?: number) =>
  request<RiskItem[]>(`/risks/${clientId ? `?client_id=${clientId}` : ""}`);
export const createRisk = (payload: RiskCreatePayload) =>
  request<RiskItem>("/risks/", { method: "POST", body: JSON.stringify(payload) });
export const updateRiskFactors = (id: number, likelihood: number, impact: number) =>
  request<RiskItem>(`/risks/${id}`, { method: "PUT", body: JSON.stringify({ likelihood, impact }) });
export const updateRiskAssociations = (id: number, threat_ids: number[], vulnerability_ids: number[]) =>
  request<RiskItem>(`/risks/${id}/associations`, { method: "PUT", body: JSON.stringify({ threat_ids, vulnerability_ids }) });

export const getRiskThreats = () => request<RiskCatalogItem[]>("/risks/threats");
export const createRiskThreat = (payload: { code: string; name: string; category: string; description?: string }) =>
  request<RiskCatalogItem>("/risks/threats", { method: "POST", body: JSON.stringify(payload) });
export const getRiskVulnerabilities = () => request<RiskCatalogItem[]>("/risks/vulnerabilities");
export const createRiskVulnerability = (payload: { code: string; name: string; category: string; description?: string }) =>
  request<RiskCatalogItem>("/risks/vulnerabilities", { method: "POST", body: JSON.stringify(payload) });

export const getRiskHeatmap = (clientId?: number) =>
  request<HeatmapCell[]>(`/risks/heatmap${clientId ? `?client_id=${clientId}` : ""}`);

// 25-P3 · tratamiento, controles y aceptación formal.
export const updateRiskTreatment = (id: number, changes: RiskTreatmentChanges) =>
  request<RiskItem>(`/risks/${id}`, { method: "PUT", body: JSON.stringify(changes) });
export const acceptRisk = (id: number, justification: string) =>
  request<RiskItem>(`/risks/${id}/accept`, { method: "POST", body: JSON.stringify({ justification }) });
export const addRiskControl = (id: number, payload: { control_id: number; owner_user_id?: number | null; due_date?: string | null; status?: RiskControlStatus }) =>
  request<RiskItem>(`/risks/${id}/controls`, { method: "POST", body: JSON.stringify(payload) });
export const updateRiskControl = (id: number, riskControlId: number, changes: Partial<Pick<RiskControl, "owner_user_id" | "due_date" | "status">>) =>
  request<RiskItem>(`/risks/${id}/controls/${riskControlId}`, { method: "PATCH", body: JSON.stringify(changes) });
export const removeRiskControl = (id: number, riskControlId: number) =>
  request<RiskItem>(`/risks/${id}/controls/${riskControlId}`, { method: "DELETE" });
