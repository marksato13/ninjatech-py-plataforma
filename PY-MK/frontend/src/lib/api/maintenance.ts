import { request } from "./client";

export type MaintenancePolicy = {
  plan: "esencial" | "operativo" | "dedicado";
  included_hours: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  include_warranty: boolean;
  include_changes: boolean;
  overage: "approve" | "reschedule";
  holidays: string[];
};

export type MaintenanceTicket = {
  id: number;
  title: string;
  priority: string;
  kind: string;
  warranty: boolean;
  minutes: number;
  counted: boolean;
  opened_at: string;
  first_response_at: string | null;
  due_at: string | null;
  sla: "on_time" | "late" | "pending" | "unconfigured" | "excluded" | "previous";
};

export type MaintenanceReport = {
  month: string;
  can_edit: boolean;
  revision: number;
  policy: MaintenancePolicy | null;
  used_minutes: number;
  excluded_minutes: number;
  remaining_minutes: number | null;
  excess_minutes: number | null;
  tickets: MaintenanceTicket[];
};

function path(systemId: number, month: string) {
  return `/client-systems/${systemId}/maintenance?month=${encodeURIComponent(month)}`;
}

export function getMaintenance(systemId: number, month: string) {
  return request<MaintenanceReport>(path(systemId, month));
}

export function saveMaintenance(systemId: number, month: string, revision: number, policy: MaintenancePolicy) {
  return request<MaintenanceReport>(path(systemId, month), {
    method: "PUT", body: JSON.stringify({ revision, policy }),
  });
}
