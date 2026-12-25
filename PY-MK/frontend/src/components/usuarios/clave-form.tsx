"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useSyncExternalStore } from "react";

import { cerrarSesion, changeMyPassword, usarEnlaceClave } from "@/lib/api";
import { getStoredUser, hasSession, isPortalRole } from "@/lib/auth";

function suscribir(aviso: () => void) {
  window.addEventListener("hashchange", aviso);
  return () => window.removeEventListener("hashchange", aviso);
}

/** Con enlace (`#token`) elige la contraseña; con sesión, cambia la temporal. */
export function ClaveForm() {
  const router = useRouter();
  // En el servidor no hay fragmento ni sesión: null hasta que carga en el navegador.
  const token = useSyncExternalStore(suscribir, () => window.location.hash.slice(1), () => null);
  const conSesion = useSyncExternalStore(suscribir, hasSession, () => false);
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [otra, setOtra] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [listo, setListo] = useState(false);

  if (listo) {
    return (
      <div className="login-form">
        <p role="status">Contraseña guardada. Vuelve a ingresar y genera nuevos códigos de respaldo desde el menú de tu cuenta.</p>
        <Link className="button button-primary" href="/login">Ingresar</Link>
      </div>
    );
  }
  if (token === null) return <div className="state-panel">Cargando…</div>;
  if (!token && !conSesion) {
    return (
      <div className="login-form">
        <p>Abre el enlace completo que te pasaron. Si ya lo usaste o caducó, pide uno nuevo.</p>
        <Link className="button button-primary" href="/recuperar">Solicitar enlace</Link>
      </div>
    );
  }

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (nueva !== otra) {
      setError("Las contraseñas no coinciden");
      return;
    }
    setGuardando(true);
    try {
      if (token) {
        await usarEnlaceClave(token, nueva);
        // La sesión que hubiera en este navegador puede ser de otra persona o ya no valer.
        cerrarSesion();
        window.history.replaceState(null, "", "/clave");
        setListo(true);
      } else {
        await changeMyPassword({ current_password: actual, new_password: nueva });
        const role = getStoredUser()?.role ?? "";
        router.replace(role === "partner" ? "/portal/projects" : isPortalRole(role) ? "/portal" : "/dashboard");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la contraseña");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="login-form" onSubmit={guardar}>
      <p className="muted-small" style={{ margin: 0 }}>
        {token ? "Solo tú la conocerás. Este enlace sirve una vez." : "Entraste con una contraseña temporal. Cámbiala para continuar."}
      </p>
      {token ? null : (
        <label>
          <span>Contraseña temporal</span>
          <input type="password" autoComplete="current-password" required value={actual} onChange={(e) => setActual(e.target.value)} />
        </label>
      )}
      <label>
        <span>Contraseña nueva (mínimo 8 caracteres)</span>
        <input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={nueva} onChange={(e) => setNueva(e.target.value)} />
      </label>
      <label>
        <span>Repite la contraseña nueva</span>
        <input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={otra} onChange={(e) => setOtra(e.target.value)} />
      </label>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {error && token && <Link href="/recuperar">Solicitar otro enlace</Link>}
      <button className="button button-primary" type="submit" disabled={guardando}>
        {guardando ? "Guardando…" : "Guardar contraseña"}
      </button>
    </form>
  );
}
