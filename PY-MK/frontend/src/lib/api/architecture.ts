import { request } from "./client";

export type ArchitectureLayer = "motivation" | "business" | "application" | "technology" | "implementation";
export type ArchitectureElement = { id: number; model_id: number; layer: ArchitectureLayer; element_type: string; name: string; description?: string | null; source_module?: string | null; source_id?: string | null; properties_json?: Record<string, unknown> | null };
export type ArchitectureRelationship = { id: number; model_id: number; source_element_id: number; target_element_id: number; relationship_type: string; label?: string | null; source_connection_id?: number | null };
export type ArchitectureModel = { id: number; client_id: number; organization_id: number; name: string; version: string; state: string; adm_phase?: string | null; status: string; elements: ArchitectureElement[]; relationships: ArchitectureRelationship[] };

export async function getArchitectureModels(): Promise<ArchitectureModel[]> { return request("/architecture/models"); }

export type TechnologySyncResult = { created: number; updated: number; unchanged: number };

export function syncArchitectureTechnology(modelId: number): Promise<TechnologySyncResult> {
  return request(`/architecture/models/${modelId}/sync-technology`, { method: "POST" });
}

export async function createArchitectureModel(payload: { client_id: number; name: string; version?: string; state: string }): Promise<ArchitectureModel> { return request("/architecture/models", { method: "POST", body: JSON.stringify(payload) }); }
export async function createArchitectureElement(modelId: number, payload: Omit<ArchitectureElement, "id" | "model_id">): Promise<ArchitectureElement> { return request(`/architecture/models/${modelId}/elements`, { method: "POST", body: JSON.stringify(payload) }); }
export async function createArchitectureRelationship(modelId: number, payload: Omit<ArchitectureRelationship, "id" | "model_id">): Promise<ArchitectureRelationship> { return request(`/architecture/models/${modelId}/relationships`, { method: "POST", body: JSON.stringify(payload) }); }

// D-25: el editor cambia y borra desde la pantalla. Un modelo aprobado responde 409.
export type ArchitectureModelInput = { name?: string; version?: string; state?: string; adm_phase?: string | null; status?: string };
export type ArchitectureElementInput = Partial<Pick<ArchitectureElement, "layer" | "element_type" | "name" | "description">>;
export type ArchitectureRelationshipInput = { relationship_type?: string; label?: string | null };
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
export const updateArchitectureModel = (id: number, p: ArchitectureModelInput) =>
  request<ArchitectureModel>(`/architecture/models/${id}`, json("PUT", p));
export const deleteArchitectureModel = (id: number) => request<void>(`/architecture/models/${id}`, { method: "DELETE" });
export const updateArchitectureElement = (id: number, p: ArchitectureElementInput) =>
  request<ArchitectureElement>(`/architecture/elements/${id}`, json("PUT", p));
export const deleteArchitectureElement = (id: number) => request<void>(`/architecture/elements/${id}`, { method: "DELETE" });
export const updateArchitectureRelationship = (id: number, p: ArchitectureRelationshipInput) =>
  request<ArchitectureRelationship>(`/architecture/relationships/${id}`, json("PUT", p));
export const deleteArchitectureRelationship = (id: number) =>
  request<void>(`/architecture/relationships/${id}`, { method: "DELETE" });
