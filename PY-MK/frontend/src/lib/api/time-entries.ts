import { buildQuery, request } from "./client";

/**
 * D-43: registro de horas en tareas y órdenes de trabajo.
 *
 * Son horas internas: el cliente y el aliado no tienen acceso (403). Cada
 * persona corrige y quita solo lo suyo (lo ajeno responde 404). El servidor
 * rechaza con 422 y un motivo en español: minutos fuera de 1..1440, más de
 * 24 h en un mismo día de Lima o un día que aún no llega.
 */
export type HorasDestino = { task_id: number } | { work_order_id: number };

export type HorasItem = {
  id: number;
  user_id: number;
  task_id: number | null;
  work_order_id: number | null;
  project_id: number | null;
  /** Día de Lima, sin hora: AAAA-MM-DD. */
  work_date: string;
  minutes: number;
  note: string | null;
  item_label: string;
  created_at: string;
  updated_at: string;
};

export type HorasInput = { work_date: string; minutes: number; note?: string | null };

export type TotalHoras = {
  user_id: number;
  user_name: string;
  project_id: number | null;
  project_name: string | null;
  minutes: number;
};

export type FiltroHoras = { task_id?: number; work_order_id?: number; date_from?: string; date_to?: string };

const BASE = "/time-entries";
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const getMyTimeEntries = (f: FiltroHoras = {}) => request<HorasItem[]>(`${BASE}/mine${buildQuery(f)}`);
export const getTimeSummary = (f: { project_id?: number; date_from?: string; date_to?: string } = {}) =>
  request<TotalHoras[]>(`${BASE}/summary${buildQuery(f)}`);
export const createTimeEntry = (destino: HorasDestino, p: HorasInput) =>
  request<HorasItem>(BASE, json("POST", { ...destino, ...p }));
export const updateTimeEntry = (id: number, p: Partial<HorasInput>) =>
  request<HorasItem>(`${BASE}/${id}`, json("PUT", p));
export const deleteTimeEntry = (id: number) => request<HorasItem>(`${BASE}/${id}`, { method: "DELETE" });
