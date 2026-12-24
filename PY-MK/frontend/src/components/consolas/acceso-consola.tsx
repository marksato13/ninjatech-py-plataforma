"use client";

import { type FormEvent, useState } from "react";

import { type IntegrationItem, removeIntegrationCredentials, saveIntegrationCredentials } from "@/lib/api";
import { confirmDelete, notifySuccess } from "@/lib/alerts";
import { fechaCorta } from "@/lib/consolas";

/** Se escribe y se sustituye, nunca se muestra: el servidor no la devuelve. */
export function AccesoConsola({ consola, onChange }: { consola: IntegrationItem; onChange: (consola: IntegrationItem) => void }) {
  const [usuario, setUsuario] = useState("");
  const [secreto, setSecreto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const guardada = consola.credentials_updated_at;

  async function ejecutar(accion: () => Promise<IntegrationItem>, aviso: string) {
    setOcupado(true);
    setError("");
    try {
      onChange(await accion());
      setUsuario("");
      setSecreto("");
      notifySuccess(aviso);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar. Inténtalo otra vez.");
    } finally {
      setOcupado(false);
    }
  }

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return ejecutar(() => saveIntegrationCredentials(consola.id, { username: usuario || null, secret: secreto }), "Credencial guardada");
  }

  async function quitar() {
    const confirmado = await confirmDelete({
      title: "¿Quitar la credencial?",
      text: `Se borrará la credencial de «${consola.name}». Para volver a usarla habrá que escribirla de nuevo.`,
      confirmText: "Quitar",
    });
    if (confirmado) await ejecutar(() => removeIntegrationCredentials(consola.id), "Credencial quitada");
  }

  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Acceso</p><h3>Credencial de la consola</h3></div>
        <span className={`badge ${guardada ? "badge-active" : "badge-draft"}`}>
          {guardada ? `Guardada el ${fechaCorta(`${guardada}Z`)}` : "Sin credencial"}
        </span>
      </div>
      <p className="muted-small">
        Se guarda cifrada y no se puede volver a ver. Usa una cuenta de solo lectura. Si cambias la dirección de la consola, se borra.
      </p>
      {/* La clave renueva el formulario: vaciado tras guardar, el navegador lo marcaba como incompleto. */}
      <form className="entity-form" key={guardada ?? "sin"} onSubmit={guardar}>
        <label className="form-field">
          <span className="form-label">Usuario (opcional si usas una clave de API)</span>
          <input autoComplete="off" maxLength={120} value={usuario} onChange={(e) => setUsuario(e.target.value)} />
        </label>
        <label className="form-field">
          <span className="form-label">Contraseña o clave de API</span>
          <input type="password" autoComplete="new-password" maxLength={2000} required value={secreto} onChange={(e) => setSecreto(e.target.value)} />
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="panel-actions">
          <button className="button button-primary" type="submit" disabled={ocupado || !secreto}>
            {guardada ? "Sustituir credencial" : "Guardar credencial"}
          </button>
          {guardada ? <button className="button button-ghost" type="button" onClick={quitar} disabled={ocupado}>Quitar</button> : null}
        </div>
      </form>
    </article>
  );
}
