import { buildQuery, request } from "./client";

export type TipoResultado = "client" | "project" | "ticket" | "work_order" | "quote";
export type ResultadoBusqueda = { type: TipoResultado; id: number; title: string; subtitle: string; href: string };

/** D-41: lo que la persona ya puede abrir. El servidor no da totales. */
export const searchAll = (q: string, signal?: AbortSignal) =>
  request<{ results: ResultadoBusqueda[] }>(`/search${buildQuery({ q })}`, { signal });
