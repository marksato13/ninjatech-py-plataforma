/**
 * Cuándo caduca la sesión, en milisegundos. El token va en una cookie httpOnly que
 * JavaScript no puede leer: aquí solo queda lo que la pantalla necesita saber.
 */
export const SESSION_KEY = "ninjasec_session";
/** Donde se guardaba el token antes de la cookie. Se borra si aparece. */
const OLD_TOKEN_KEY = "ninjasec_token";
export const USER_KEY = "ninjasec_user";
/** Entró otra persona: lo que estaba cargado no le corresponde. */
export const SESSION_CHANGED = "ninjasec:session-changed";

// Canonical user type — used for both session storage and API responses (/auth/me)
export type AuthUser = {
  id: number;
  name?: string;
  full_name?: string;
  role: string;
  email: string;
  job_title?: string | null;
  /** Vacío: las iniciales. `gen:<n>`: uno de los dibujos. Otra cosa: la imagen subida. */
  avatar_url?: string | null;
  is_active?: boolean;
  organization_id?: number | null;
  redirect_to?: string;
  /** Entró con una contraseña temporal: solo puede cambiarla. */
  must_change_password?: boolean;
};

export function hasSession(): boolean {
  if (typeof window === "undefined") return false;
  localStorage.removeItem(OLD_TOKEN_KEY);
  return localStorage.getItem(SESSION_KEY) !== null;
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

/** El servidor ya dejó la cookie: del token solo se guarda cuándo caduca. */
export function persistSession(token: string, user: AuthUser): void {
  if (typeof window === "undefined") return;
  const previous = getStoredUser();
  renewSession(token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  if (previous?.id !== user.id || previous?.role !== user.role) window.dispatchEvent(new Event(SESSION_CHANGED));
}

/** Tras cambiar la contraseña, la sesión sigue con otro token. */
export function renewSession(token: string): void {
  if (typeof window !== "undefined") localStorage.setItem(SESSION_KEY, String(getTokenExpiry(token) ?? 0));
}

/** Olvida la sesión en la pantalla. Para cerrarla de verdad, `cerrarSesion`. */
export function clearSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(OLD_TOKEN_KEY);
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(USER_KEY);
}

function getTokenExpiry(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))
    );
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isSessionExpired(): boolean {
  if (!hasSession()) return false;
  const expiry = Number(localStorage.getItem(SESSION_KEY));
  return expiry > 0 && Date.now() >= expiry;
}

export function isAdminRole(role: string): boolean {
  return role === "super_admin" || role === "admin";
}

export function isPortalRole(role: string): boolean {
  return role === "client" || role === "partner";
}

export function getSessionDisplayName(): string {
  const user = getStoredUser();
  return user?.name || user?.email || "Sesion activa";
}
