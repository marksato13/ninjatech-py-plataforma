import { buildQuery, downloadFile, request } from "./client";

/**
 * Solicitudes, cotizaciones y órdenes de trabajo (planificación 36).
 * Los decimales llegan como texto: los montos los calcula el servidor.
 */

export type EstadoSolicitud = "new" | "reviewing" | "quoted" | "converted" | "discarded";
export type EstadoCotizacion = "draft" | "sent" | "approved" | "rejected" | "expired" | "superseded";
export type EstadoOrden =
  | "pending_assignment" | "assigned" | "in_progress" | "on_hold" | "completed" | "accepted" | "closed" | "cancelled";
export type Prioridad = "low" | "medium" | "high" | "critical";
export type TipoItem = "labor" | "material" | "travel";

export type EventoTrabajo = { from_status: string | null; to_status: string; note: string | null; created_at: string };

type EnlaceCatalogo = { service_id?: number | null; service_request_id?: number | null };
export type Solicitud = EnlaceCatalogo & {
  id: number; client_id: number; site_id: number | null; title: string; description: string | null;
  priority: Prioridad; status: EstadoSolicitud; line_id: number | null; created_at: string;
};
export type SolicitudDetalle = Solicitud & { events: EventoTrabajo[] };
export type SolicitudInput = EnlaceCatalogo & {
  client_id?: number; site_id?: number | null; title: string; description?: string | null; priority: Prioridad;
};

export type CobroPartida = "standard" | "setup" | "renewal" | "optional";
export type FichaCotizada = {
  title: string; kind: string; revision: number | null; summary: string | null;
  valid_from: string | null; valid_until: string | null;
  components: { title: string; quantity: number; unit: string; duration_months: number | null }[];
};

export type ItemCotizacion = { billing?: CobroPartida; kind: TipoItem; description: string; quantity: string; unit_price: string; line_total: string };
export type Cotizacion = {
  id: number; request_id: number; number: string; version: number; status: EstadoCotizacion; currency: "PEN" | "USD";
  subtotal: string; tax: string; total: string; valid_until: string; sent_at: string | null; decided_at: string | null;
  decision_note: string | null; work_order_id: number | null;
  review_pending?: boolean;
};
export type QuoteReview = {
  status: "not_required" | "required" | "pending" | "approved" | "changes_requested";
  revision: number;
  limit: string | null;
  can_review: boolean;
  note: string | null;
};
export type CotizacionDetalle = Cotizacion & {
  catalog_snapshot?: FichaCotizada | null;
  items: ItemCotizacion[]; events: EventoTrabajo[];
  review?: QuoteReview | null;
};
export type CotizacionInput = {
  refresh_catalog?: boolean;
  items: { billing?: CobroPartida; kind: TipoItem; description: string; quantity: string; unit_price: string }[];
  valid_until: string; currency: "PEN" | "USD"; with_igv: boolean;
};

/** El cliente no recibe la línea, quién la atiende ni el contacto de la sede. */
export type Orden = {
  external_number?: string | null;
  id: number; number: string; status: EstadoOrden; client_id: number; client_name: string; site_name: string | null;
  site_address: string | null; title: string; scheduled_for: string | null; started_at: string | null;
  completed_at: string | null; accepted_at: string | null; closed_at: string | null; completion_note: string | null;
  line_id?: number | null; assigned_to?: number | null; assignee_name?: string | null; contact_name?: string | null; contact_phone?: string | null;
};
/** D-44: la nota del cliente tras su conformidad. */
export type Valoracion = { score: number; comment: string | null; created_at: string };
/** Sin valoraciones, `average` llega null: no hay promedio que mostrar. */
export type ResumenValoraciones = {
  count: number; average: number | null;
  recent: (Valoracion & { work_order_id: number; work_order_number: string; client_name: string })[];
};
export type OrdenDetalle = Orden & {
  delivery_service_id?: number | null;
  items: { kind: TipoItem; description: string; quantity: string }[]; events: EventoTrabajo[];
  rating?: Valoracion | null;
};
export type WorkOrderProject = { id: number; name: string };

const enviar = <T>(ruta: string, cuerpo?: unknown, method = "POST") =>
  request<T>(ruta, { method, ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }) });

export const getWorkRequests = () => request<Solicitud[]>("/work-requests");
export const getClientWorkRequests = (clientId: number) =>
  request<Solicitud[]>(`/work-requests${buildQuery({ client_id: clientId })}`);
export const createWorkRequest = (p: SolicitudInput) => enviar<SolicitudDetalle>("/work-requests", p);
export const moveWorkRequest = (id: number, status: "reviewing" | "discarded", note?: string | null) =>
  enviar<SolicitudDetalle>(`/work-requests/${id}/status`, { status, note: note ?? null });
export const createQuote = (requestId: number, p: CotizacionInput) =>
  enviar<CotizacionDetalle>(`/work-requests/${requestId}/quotes`, p);

export const getQuotes = () => request<Cotizacion[]>("/quotes");
export const getClientQuotes = (clientId: number) =>
  request<Cotizacion[]>(`/quotes${buildQuery({ client_id: clientId })}`);
export const getQuote = (id: number) => request<CotizacionDetalle>(`/quotes/${id}`);
/** D-40: el PDF lo arma el servidor con los mismos importes que la pantalla. */
export const downloadQuotePdf = (id: number, nombre: string) => downloadFile(`/quotes/${id}/pdf`, `${nombre}.pdf`);
export const updateQuote = (id: number, p: CotizacionInput, revision: number) =>
  enviar<CotizacionDetalle>(`/quotes/${id}${buildQuery({ revision })}`, p, "PUT");
export const sendQuote = (id: number, revision: number) =>
  enviar<CotizacionDetalle>(`/quotes/${id}/send${buildQuery({ revision })}`);
export const reviewQuote = (id: number, revision: number, decision: "request" | "approve" | "return", note?: string) =>
  enviar<CotizacionDetalle>(`/quotes/${id}/review`, { revision, decision, note });
export const decideQuote = (id: number, decision: "approved" | "rejected", note?: string | null) =>
  enviar<CotizacionDetalle>(`/quotes/${id}/decision`, { decision, note: note ?? null });
export const newQuoteVersion = (id: number) => enviar<CotizacionDetalle>(`/quotes/${id}/versions`);

export const getWorkOrders = () => request<Orden[]>("/work-orders");
export const getProjectWorkOrders = (projectId: number, signal?: AbortSignal) =>
  request<Orden[]>(`/work-orders${buildQuery({ project_id: projectId })}`, { signal });
export const getWorkOrder = (id: number) => request<OrdenDetalle>(`/work-orders/${id}`);
export const rateWorkOrder = (id: number, p: { score: number; comment?: string | null }) =>
  enviar<Valoracion>(`/work-orders/${id}/rating`, p);
export const getWorkOrderRatingSummary = () => request<ResumenValoraciones>("/work-orders/ratings/summary");
export const getWorkOrderProjects = (id: number, signal?: AbortSignal) =>
  request<WorkOrderProject[]>(`/work-orders/${id}/projects`, { signal });
export const changeWorkOrderProjects = (id: number, changes: { add: number[]; remove: number[] }) =>
  enviar<WorkOrderProject[]>(`/work-orders/${id}/projects`, changes, "PATCH");
export const assignWorkOrder = (id: number, p: { assigned_to: number; scheduled_for: string | null }) =>
  enviar<OrdenDetalle>(`/work-orders/${id}/assign`, p);
export const moveWorkOrder = (
  id: number, status: "in_progress" | "on_hold" | "completed" | "accepted" | "closed" | "cancelled", note?: string | null,
) => enviar<OrdenDetalle>(`/work-orders/${id}/status`, { status, note: note ?? null });
