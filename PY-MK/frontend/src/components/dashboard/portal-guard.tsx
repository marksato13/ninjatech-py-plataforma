"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, type ReactNode, useEffect, useRef, useState } from "react";

import { SesionExpiradaListener } from "@/components/auth/sesion-expirada-listener";
import { getMe } from "@/lib/api";
import { type AuthUser, SESSION_CHANGED, USER_KEY, clearSession, hasSession, isPortalRole, isSessionExpired } from "@/lib/auth";
import { esRechazoDeSesion, LOGIN_EXPIRED_PATH, SessionExpiredError } from "@/lib/session-expired";

const PortalUser = createContext<AuthUser | null>(null);

export function usePortalUser() {
  const user = useContext(PortalUser);
  if (!user) throw new Error("Se requiere una sesión de portal validada.");
  return user;
}

export function PortalGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  // En desarrollo, StrictMode corre el efecto dos veces: la segunda ya no ve la
  // sesión caducada (la borró la primera) y cambiaba /login?expired=1 por /login.
  const caducada = useRef(false);
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const outsideProjects = user?.role === "partner" && !/^\/portal\/projects(?:\/\d+)?\/?$/.test(pathname);
  useEffect(() => {
    if (outsideProjects) router.replace("/portal/projects");
  }, [outsideProjects, router]);
  // Sin respuesta del servidor no se deja pasar, pero tampoco se cierra la sesión.
  const [sinConexion, setSinConexion] = useState(false);
  const [intento, setIntento] = useState(0);
  const [message, setMessage] = useState("Validando sesión...");

  useEffect(() => {
    if (caducada.current) return;
    if (!hasSession()) {
      router.replace("/login");
      return;
    }
    // El panel ya lo comprobaba; el portal dejaba pasar al getMe con la sesión caducada.
    if (isSessionExpired()) {
      caducada.current = true;
      clearSession();
      router.replace(LOGIN_EXPIRED_PATH);
      return;
    }

    let active = true;
    function revalidate() {
      active = false;
      setUser(null);
      setIntento((n) => n + 1);
    }
    function onStorage(event: StorageEvent) {
      if (event.key === USER_KEY || event.key === null) revalidate();
    }
    async function validate() {
      try {
        const me = await getMe();
        if (!active) return;
        if (me.must_change_password) {
          router.replace("/clave");
          return;
        }
        if (!isPortalRole(me.role)) {
          router.replace("/dashboard");
          return;
        }
        setUser(me);
      } catch (err) {
        if (!active) return;
        // Sesión caducada: el aviso ya lleva a /login?expired=1; no lo pisamos.
        if (err instanceof SessionExpiredError) return;
        if (!esRechazoDeSesion(err)) {
          setSinConexion(true);
          return;
        }
        clearSession();
        setMessage("Sesión inválida. Redirigiendo...");
        router.replace("/login");
      }
    }

    void validate();
    window.addEventListener(SESSION_CHANGED, revalidate);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      window.removeEventListener(SESSION_CHANGED, revalidate);
      window.removeEventListener("storage", onStorage);
    };
  }, [router, intento]);

  return (
    <>
      <SesionExpiradaListener />
      {user && !outsideProjects ? <PortalUser.Provider value={user}>{children}</PortalUser.Provider> : sinConexion ? (
        <div className="state-panel" role="alert">
          <p>No se pudo comprobar tu sesión. Revisa tu conexión y vuelve a intentarlo.</p>
          <button
            className="button button-primary"
            type="button"
            onClick={() => { setSinConexion(false); setIntento((n) => n + 1); }}
          >
            Reintentar
          </button>
        </div>
      ) : <div className="state-panel">{message}</div>}
    </>
  );
}
