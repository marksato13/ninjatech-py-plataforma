import { request } from "./client";

export type OfferType = "service" | "solution" | "product" | "package";
type Readiness = "available" | "training" | "pilot" | "paused";
type Preparation = { readiness?: Readiness | null; training_goal?: string | null; tools?: string[] | null };
export type OfferDetails = Preparation & {
  kind: OfferType;
  valid_from: string | null;
  valid_until: string | null;
  components: { service_id: number; service_title?: string | null; quantity: number; unit: string; duration_months: number | null }[];
  private_repositories?: { label: string; url: string }[] | null;
};

/** El área puede completarse después del alta, antes de convertir una solicitud. */
export type ServiceItem = Preparation & { id: number; title: string; slug: string; area_id?: number | null; line_id?: number | null; offer_type?: OfferType | null; category?: string | null; summary?: string | null; description?: string | null; price_label?: string | null; is_public?: boolean; active: boolean };
export type ServiceRequestItem = { id: number; service_id: number; requester_name: string; requester_email: string; status: string; request_type?: string | null; message?: string | null; created_at?: string | null; client_id?: number | null; project_id?: number | null; line_id?: number | null };

export async function getServices(): Promise<ServiceItem[]> {
  return request<ServiceItem[]>("/services/");
}

type PackagePartInput = {
  quantity: number; unit: string; duration_months: number | null;
} & ({ service_id: number } | { new_service: { title: string; slug: string; tools: string[]; training_goal?: string } });

export async function createService(payload: Preparation & { package_parts?: PackagePartInput[]; title: string; slug: string; offer_type?: OfferType; area_id?: number | null; category?: string | null; summary?: string | null; description?: string | null; price_label?: string | null; is_public?: boolean; active?: boolean }): Promise<ServiceItem> {
  return request<ServiceItem>("/services/", { method: "POST", body: JSON.stringify(payload) });
}

export async function assignServiceArea(serviceId: number, areaId: number): Promise<ServiceItem> {
  return request<ServiceItem>(`/services/${serviceId}/area`, { method: "PATCH", body: JSON.stringify({ area_id: areaId }) });
}

export async function deleteService(serviceId: number): Promise<{ message: string }> {
  return request<{ message: string }>(`/services/${serviceId}`, { method: "DELETE" });
}

export async function getServiceRequests(): Promise<ServiceRequestItem[]> {
  return request<ServiceRequestItem[]>("/services/requests");
}

export async function createServiceRequest(payload: { service_id: number; requester_name: string; requester_email: string; message?: string | null; request_type?: string | null; client_id?: number | null }): Promise<ServiceRequestItem> {
  // Con `request` viaja el token si hay sesion: asi el backend enlaza la
  // solicitud del portal a la empresa del cliente. Sin sesion sigue siendo publica.
  return request<ServiceRequestItem>("/services/requests", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateServiceRequestStatus(requestId: number, status: string): Promise<ServiceRequestItem> {
  return request<ServiceRequestItem>(`/services/requests/${requestId}`, { method: "PATCH", body: JSON.stringify({ status }) });
}

// Solicitud aprobada -> proyecto, con el area del servicio. `client_id` solo hace
// falta si la solicitud llego del formulario publico (sin cliente).
export async function convertServiceRequest(requestId: number, payload: { project_type_id: number; client_id?: number | null; name?: string | null; description?: string | null }): Promise<ServiceRequestItem> {
  return request<ServiceRequestItem>(`/services/requests/${requestId}/convert`, { method: "POST", body: JSON.stringify(payload) });
}

// Borrador, aprobación e historial (20-P-12). La web solo cambia con `publishServiceDraft`.
export type ServiceContent = Preparation & { offer_details?: OfferDetails | null; title: string; category?: string | null; summary?: string | null; description?: string | null; price_label?: string | null; is_public: boolean; active: boolean };
export type ServiceRevision = ServiceContent & {
  id: number; service_id: number; revision: number; status: "draft" | "submitted" | "published" | "superseded"; edit_version: number;
  review_note?: string | null; edited_by_name?: string | null; approved_by_name?: string | null; approved_at?: string | null; updated_at: string;
};
export type ServiceRevisions = { live: ServiceContent; draft?: ServiceRevision | null; history: ServiceRevision[] };
export type OpenRevision = { service_id: number; status: ServiceRevision["status"] };

export async function getOpenRevisions(): Promise<OpenRevision[]> {
  return request<OpenRevision[]>("/services/revisions/open");
}

export async function getServiceRevisions(serviceId: number): Promise<ServiceRevisions> {
  return request<ServiceRevisions>(`/services/${serviceId}/revisions`);
}

/** `editVersion`: la del borrador que se tenía delante; 0 si no había. */
export async function saveServiceDraft(serviceId: number, editVersion: number, content: ServiceContent): Promise<ServiceRevisions> {
  // La composición tiene un contrato cerrado, los campos de preparación viajan a su lado.
  const body = { ...content, edit_version: editVersion };
  if (content.offer_details) {
    const { readiness, training_goal, tools, ...composition } = content.offer_details;
    Object.assign(body, { readiness, training_goal, tools, offer_details: composition });
  }
  return request<ServiceRevisions>(`/services/${serviceId}/draft`, { method: "PUT", body: JSON.stringify(body) });
}

export async function submitServiceDraft(serviceId: number, editVersion: number): Promise<ServiceRevisions> {
  return request<ServiceRevisions>(`/services/${serviceId}/draft/submit`, { method: "POST", body: JSON.stringify({ edit_version: editVersion }) });
}

export async function publishServiceDraft(serviceId: number, editVersion: number): Promise<ServiceRevisions> {
  return request<ServiceRevisions>(`/services/${serviceId}/draft/publish`, { method: "POST", body: JSON.stringify({ edit_version: editVersion }) });
}

export async function returnServiceDraft(serviceId: number, editVersion: number, note: string): Promise<ServiceRevisions> {
  return request<ServiceRevisions>(`/services/${serviceId}/draft/return`, { method: "POST", body: JSON.stringify({ edit_version: editVersion, note }) });
}

export async function discardServiceDraft(serviceId: number, editVersion: number): Promise<ServiceRevisions> {
  return request<ServiceRevisions>(`/services/${serviceId}/draft?edit_version=${editVersion}`, { method: "DELETE" });
}

export async function restoreServiceRevision(serviceId: number, revisionId: number): Promise<ServiceRevisions> {
  return request<ServiceRevisions>(`/services/${serviceId}/revisions/${revisionId}/restore`, { method: "POST" });
}

export type ServiceCapabilities = {
  skills: { id: number; name: string; active: boolean; minimum_level: number | null }[];
  profiles: {
    id: number; name: string; role: string; active: boolean; linked: boolean;
    approved_levels: Record<number, number> | null;
  }[] | null;
};

export function getServiceCapabilities(serviceId: number): Promise<ServiceCapabilities> {
  return request<ServiceCapabilities>(`/services/${serviceId}/capabilities`);
}

export function setServiceCapability(serviceId: number, item:
  | { kind: "skills"; id: number; level: number | null }
  | { kind: "profiles"; id: number; linked: boolean }
): Promise<void> {
  const enabled = item.kind === "skills" ? item.level !== null : item.linked;
  const body = item.kind === "skills" && enabled ? JSON.stringify({ minimum_level: item.level }) : undefined;
  return request<void>(`/services/${serviceId}/capabilities/${item.kind}/${item.id}`, {
    method: enabled ? "PUT" : "DELETE", body,
  });
}

export type PersonalService = {
  id: number;
  title: string;
  requirements: { name: string; minimum_level: number; approved_level: number | null }[] | null;
};

export function getMyServices(signal?: AbortSignal) {
  return request<PersonalService[]>("/services/my-capabilities", { signal });
}
