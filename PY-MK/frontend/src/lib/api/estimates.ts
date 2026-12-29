import { request } from "./client";
import type { Moneda } from "./payments";

export type Hours = { role: string; hours: string };
export type Line = Hours & {
  kind: "labor" | "infra" | "license" | "support";
  recurring: boolean;
  unit_cost: string;
  risk_percent: string;
};
export type Draft = { revision: number; currency: Moneda; items: Line[] };
export type Version = Draft & {
  version: number;
  status: "draft" | "submitted" | "approved" | "rejected";
  one_time: string;
  monthly: string;
  created_by: number;
  reviewed_by: number | null;
  reviewed_at: string | null;
};
export type Overview = {
  versions: Version[];
  rates: { role: string; unit_cost: string; currency: Moneda }[];
  proposals: (Hours & { user_id: number })[];
  has_milestones: boolean;
  can_publish: boolean;
};
export type Installment = { title: string; percent: string; due_date: string | null };
export type Proposal = { revision: number; amount: string; installments: Installment[]; confirm: true };
export type Review = { revision: number; action: "submit" | "reject" | "approve" };

const path = (id: number) => `/payment-milestones/projects/${id}/estimate`;

export const getEstimate = (id: number) => request<Overview>(path(id));
export function updateEstimate(id: number, change: Draft | Proposal | Review) {
  const suffix = "installments" in change ? "/milestones" : "action" in change ? "/review" : "";
  return request<Overview>(path(id) + suffix, { method: "POST", body: JSON.stringify(change) });
}
export function suggestHours(id: number, hours: Hours) {
  return request<Hours>(path(id) + "/hours", { method: "PUT", body: JSON.stringify(hours) });
}
