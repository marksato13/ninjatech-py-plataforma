"use client";

import { useRouter } from "next/navigation";
import { ReactNode, useEffect, useRef, useState } from "react";

import { SesionExpiradaListener } from "@/components/auth/sesion-expirada-listener";
import { cerrarSesion, getMe } from "@/lib/api";
import { clearSession, hasSession, isSessionExpired } from "@/lib/auth";
import { esRechazoDeSesion, LOGIN_EXPIRED_PATH, SessionExpiredError } from "@/lib/session-expired";

const DASHBOARD_ROLES = ["super_admin", "admin", "collaborator"];

export function DashboardGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  // En desarrollo, StrictMode corre el efecto dos veces: la segunda ya no ve la
  // sesión caducada (la borró la primera) y cambiaba /login?expired=1 por /login.
  const caducada = useRef(false);
  const [allowed, setAllowed] = useState(false);
  // Sin respuesta del servidor no se deja pasar, pero tampoco se cierra la sesión.
  const [sinConexion, setSinConexion] = useState(false);
  const [intento, setIntento] = useState(0);
  const [message, setMessage] = useState("Validando sesion...");

  useEffect(() => {
    if (caducada.current) return;
    if (!hasSession()) {
      router.replace("/login");
      return;
    }
    if (isSessionExpired()) {
      caducada.current = true;
      clearSession();
      router.replace(LOGIN_EXPIRED_PATH);
      return;
    }

    async function validate() {
      try {
        const me = await getMe();
        if (me.must_change_password) {
          router.replace("/clave");
          return;
        }
        if (me.role === "client" || me.role === "partner") {
          router.replace(me.role === "partner" ? "/portal/projects" : "/portal");
          return;
        }
        if (!DASHBOARD_ROLES.includes(me.role)) {
          cerrarSesion();
          router.replace("/login");
          return;
        }
        setAllowed(true);
      } catch (err) {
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

    validate();
  }, [router, intento]);

  return (
    <>
      <SesionExpiradaListener />
      {allowed ? children : sinConexion ? (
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
