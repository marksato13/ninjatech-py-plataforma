import { request, requestPublic, SESSION_HEADERS } from "./client";
import { type AuthUser, clearSession, hasSession, renewSession } from "@/lib/auth";

export type { AuthUser }; // re-export so @/lib/api consumers still get the type

export type LoginResponse = {
  access_token: string;
  token_type: string;
  redirect_to: string;
  user: { id: number; name: string; role: string; email: string; job_title?: string };
};

/**
 * Pública: el login no necesita sesión, y con `request` una sesión vieja guardada
 * convertía «contraseña incorrecta» (401) en «sesión expirada».
 */
export async function login(email: string, password: string): Promise<LoginResponse> {
  return requestPublic<LoginResponse>("/auth/login", {
    method: "POST",
    credentials: "include", // para que el navegador guarde la cookie
    body: JSON.stringify({ email, password }),
  });
}

export type GoogleLoginConfig = { enabled: boolean; client_id: string };

export async function getGoogleLoginConfig(): Promise<GoogleLoginConfig> {
  return requestPublic<GoogleLoginConfig>("/auth/google/config");
}

export async function loginWithGoogle(credential: string): Promise<LoginResponse> {
  return requestPublic<LoginResponse>("/auth/google", {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ credential }),
  });
}

/**
 * Sale de este navegador al momento y pide al servidor que anule el acceso y borre la
 * cookie. Si no hay conexión, la persona sale igual y el acceso caduca por su cuenta.
 */
export function cerrarSesion(): void {
  const conSesion = hasSession();
  clearSession();
  if (!conSesion) return;
  // keepalive: la petición sobrevive al cambio de página. Sin `request`, que con la
  // sesión caducada avisaría de sesión expirada a quien solo quería salir.
  void requestPublic("/auth/logout", {
    method: "POST", keepalive: true, credentials: "include", headers: SESSION_HEADERS,
  }).catch(() => undefined);
}

export async function getMe(): Promise<AuthUser> {
  return request<AuthUser>("/auth/me");
}

export async function updateMyProfile(payload: { full_name?: string | null; job_title?: string | null }): Promise<{ message: string }> {
  return request<{ message: string }>("/auth/profile", { method: "PATCH", body: JSON.stringify(payload) });
}

/** Lo que el backend deja guardado, para refrescar la sesión sin pedir /auth/me otra vez. */
export type RespuestaAvatar = { avatar_url: string | null };

export async function subirMiAvatar(archivo: File): Promise<RespuestaAvatar> {
  const body = new FormData();
  body.append("archivo", archivo);
  return request<RespuestaAvatar>("/auth/avatar", { method: "POST", body });
}

export async function elegirMiAvatarDibujado(variante: number): Promise<RespuestaAvatar> {
  return request<RespuestaAvatar>("/auth/avatar/dibujado", {
    method: "POST",
    body: JSON.stringify({ variante }),
  });
}

export async function quitarMiAvatar(): Promise<RespuestaAvatar> {
  return request<RespuestaAvatar>("/auth/avatar", { method: "DELETE" });
}

export async function changeMyPassword(payload: { current_password: string; new_password: string }): Promise<{ message: string }> {
  const r = await request<{ message: string; access_token: string }>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  renewSession(r.access_token);
  return r;
}

/** Pública: el enlace de un solo uso sustituye a la sesión. */
export async function usarEnlaceClave(token: string, newPassword: string): Promise<{ message: string }> {
  return requestPublic<{ message: string }>("/auth/password-link", {
    method: "POST",
    body: JSON.stringify({ token, new_password: newPassword }),
  });
}

export function recoverAccess(email: string) {
  return requestPublic<{ message: string }>("/auth/recovery/request", {
    method: "POST", body: JSON.stringify({ email }),
  });
}

export function redeemBackupCode(email: string, code: string, newPassword: string) {
  return requestPublic<{ message: string }>("/auth/recovery/code", {
    method: "POST", body: JSON.stringify({ email, code, new_password: newPassword }),
  });
}

export function generateBackupCodes(currentPassword: string) {
  return request<{ codes: string[] }>("/auth/recovery/codes", {
    method: "POST", body: JSON.stringify({ current_password: currentPassword }),
  });
}

export function sendRecoveryEmail(userId: number) {
  return request<{ message: string }>(`/users/${userId}/recovery-email`, { method: "POST" });
}
