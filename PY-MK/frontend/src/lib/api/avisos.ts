import { request } from "./client";

export type TipoAviso = "cotizacion" | "orden" | "ticket" | "documento" | "avance";
export type AvisoCliente = {
  key: string; kind: TipoAviso; title: string; detail: string | null; href: string; at: string; read: boolean;
};
export type AvisosCliente = { items: AvisoCliente[]; unread: number };

/** D-45: lo que cambió en las cosas del cliente en los últimos 30 días. */
export const getClientNotices = () => request<AvisosCliente>("/client-notices");

export const markClientNoticesRead = (keys: string[]) =>
  request<AvisosCliente>("/client-notices/read", { method: "POST", body: JSON.stringify({ keys }) });

export const markAllClientNoticesRead = () =>
  request<AvisosCliente>("/client-notices/read-all", { method: "POST" });
