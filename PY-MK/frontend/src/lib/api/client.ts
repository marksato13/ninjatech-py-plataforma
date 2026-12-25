import { hasSession, isSessionExpired } from "@/lib/auth";
import { ApiError, notifySessionExpired, SessionExpiredError } from "@/lib/session-expired";

// Mensajes de sistema del servidor mostrados en el dashboard. Se traducen por
// coincidencia exacta para respetar los demás errores y cualquier contenido del usuario.
const dashboardRoleErrors = new Map([
  ["Los accesos se ajustan solo a admins y colaboradores", "Los accesos se ajustan solo a admins y carnalitos"],
  ["Las líneas se asignan solo a admins y colaboradores", "Las líneas se asignan solo a admins y carnalitos"],
  ["Se asigna a un colaborador activo.", "Se asigna a un carnalito activo."],
  ["Colaborador no encontrado", "Carnalito no encontrado"],
  ["No está configurado el rol de colaborador", "No está configurado el rol de carnalito"],
  ["Esta ruta es solo para colaboradores", "Esta ruta es solo para carnalitos"],
]);

/**
 * Sin configurar (desarrollo), la API se busca en el mismo host de la página: el
 * navegador no manda la cookie de sesión de `localhost` a `127.0.0.1`, ni al revés.
 */
export const API_BASE = process.env.NEXT_PUBLIC_API_URL
  ?? `http://${typeof window === "undefined" ? "127.0.0.1" : window.location.hostname}:8024/api/v1`;

/** El servidor solo acepta la cookie con esta cabecera, que otra web no puede poner. */
export const SESSION_HEADERS = { "X-Sesion-Web": "1" };

/** `detail` puede ser un texto o un objeto con su `message`. */
function errorMessage(body: { message?: unknown; detail?: unknown }): string | undefined {
  const detail = body.message ?? body.detail;
  const text = detail && typeof detail === "object" ? (detail as { message?: unknown }).message : detail;
  return typeof text === "string" ? text : undefined;
}

async function requestResponse(path: string, options?: RequestInit): Promise<Response> {
  const conSesion = hasSession();
  if (isSessionExpired()) {
    notifySessionExpired();
    throw new SessionExpiredError();
  }
  const isFormData = typeof FormData !== "undefined" && options?.body instanceof FormData;

  const response = await fetch(`${API_BASE}${path}`, {
    cache: "no-store",
    credentials: "include",
    ...options,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(conSesion ? SESSION_HEADERS : {}),
      ...(options?.headers ?? {}),
    },
  });

  // 401 con sesión: el servidor ya no la acepta (revocada, usuario
  // desactivado, clave rotada). Es lo mismo que caducar. Sin sesión, el 401 es de
  // la propia ruta y se trata como cualquier otro error.
  if (response.status === 401 && conSesion) {
    notifySessionExpired();
    throw new SessionExpiredError();
  }

  if (!response.ok) {
    let message = `Error ${response.status}`;
    try {
      const err = await response.json();
      message = errorMessage(err) ?? message;
    } catch { /* ignore */ }
    if (typeof window !== "undefined" && /^\/dashboard(?:\/|$)/.test(window.location.pathname)) {
      message = dashboardRoleErrors.get(message) ?? message;
    }
    throw new ApiError(message, response.status);
  }

  return response;
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await requestResponse(path, options);
  // 204: la operación se hizo y no hay cuerpo que leer.
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function requestBlob(path: string): Promise<Blob> {
  const response = await requestResponse(path, { redirect: "error" });
  return response.blob();
}

export async function requestPublic<T>(path: string, options?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && options?.body instanceof FormData;
  const response = await fetch(`${API_BASE}${path}`, {
    cache: "no-store",
    ...options,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(options?.headers ?? {}),
    },
  });
  if (!response.ok) {
    let message = `Error ${response.status}`;
    try {
      const err = await response.json();
      message = errorMessage(err) ?? message;
    } catch { /* ignore */ }
    throw new ApiError(message, response.status);
  }
  return response.json() as Promise<T>;
}

export async function downloadFile(path: string, filenameFallback: string): Promise<void> {
  // Por la vía común: así una sesión caducada lleva a entrar y el error trae su motivo.
  const response = await requestResponse(path);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filenameFallback;
  a.click();
  URL.revokeObjectURL(url);
}

export function buildQuery(filters: Record<string, string | number | boolean | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(filters)) {
    if (val !== undefined && val !== null && val !== "") {
      params.set(key, String(val));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
