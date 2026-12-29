import { request } from "./client";

export type Profile = "web" | "managed" | "cloud" | "ot";
export type Requirement = { code: string; label: string; guidance: string; responsible: string; mandatory: boolean };
type Option = { id: number; title: string };
export type Proof = Option & { version: number; owner: number | null; reviewer: number | null; verified_at: string | null; client_approved_at: string | null };
export type Evidence = {
  code: string; label?: string | null; document_id?: number | null; version?: number | null; exception?: string | null;
};
export type Content = {
  profile: Profile; artifact: string; scope: string; support: boolean;
  window_id: number | null; deployment_id: number | null; evidence: Evidence[];
};
export type Revision = {
  revision: number; created_by: number; created_at: string; approved_by: number | null; approved_at: string | null;
  content: Content; plan_revision: number | null; documents: Proof[];
};
export type Delivery = {
  project: string; quote: string; quote_version: number; service: string; scope: string; plan_revision: number | null;
  profiles: Record<Profile, Requirement[]>; sla: Requirement; documents: Proof[];
  windows: Option[] | null; deployments: Option[] | null; history: Revision[];
  issues: string[]; can_edit: boolean; can_approve: boolean; stale: boolean;
};
export type Change = { revision: number; was_approved: boolean; content: Content } | { revision: number };

const route = (order: number, project: number) => `/work-orders/${order}/projects/${project}/delivery`;
export const getDelivery = (order: number, project: number, signal: AbortSignal) =>
  request<Delivery>(route(order, project), { signal });
export const changeDelivery = (order: number, project: number, input: Change) =>
  request<Delivery>(route(order, project) + ("content" in input ? "" : "/approve"), {
    method: "POST", body: JSON.stringify(input),
  });
