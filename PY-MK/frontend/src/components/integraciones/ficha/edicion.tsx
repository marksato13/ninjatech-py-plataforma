import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { DashboardUser, IntegrationItem, updateIntegration } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";

import type { Consulta } from "./consulta";
import { ENTORNOS } from "./datos";
import { CampoResponsable } from "./responsable";

type Props = { consola: IntegrationItem; usuarios: Consulta<DashboardUser[]> };

/** Editar la consola. El borrador no cambia lo que muestra la ficha hasta guardar. */
export function EdicionConsola({ consola, usuarios }: Props) {
  const queryClient = useQueryClient();
  const [borrador, setBorrador] = useState<IntegrationItem | null>(null);
  const [guardando, setGuardando] = useState(false);
  const actual = borrador ?? consola;
  const cambiar = (cambio: Partial<IntegrationItem>) => setBorrador({ ...actual, ...cambio });

  async function guardar(event: FormEvent) {
    event.preventDefault();
    if (guardando) return;
    setGuardando(true);
    try {
      const guardada = await updateIntegration(actual.id, {
        name: actual.name,
        base_url: actual.base_url,
        status: actual.status,
        environment: actual.environment || null,
        license_type: actual.license_type || null,
        // Una fecha vacía no es una fecha válida para el servidor.
        license_expires_at: actual.license_expires_at || null,
        responsible_user_id: actual.responsible_user_id,
      });
      queryClient.setQueryData(QK.integration(actual.id), guardada);
      setBorrador(null);
      void queryClient.invalidateQueries({ queryKey: ["integrations"] });
      notifySuccess("Consola actualizada");
    } catch (err) {
      notifyError("No se pudo guardar", err instanceof Error ? err.message : undefined);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Configuración</p><h3>Editar consola</h3></div>
      </div>
      <form className="entity-form" onSubmit={guardar}>
        <label className="form-field">
          <span className="form-label">Nombre</span>
          <input required maxLength={120} value={actual.name} onChange={(e) => cambiar({ name: e.target.value })} />
        </label>
        <label className="form-field">
          <span className="form-label">Dirección</span>
          <input required maxLength={255} value={actual.base_url} onChange={(e) => cambiar({ base_url: e.target.value })} placeholder="https://…" />
        </label>
        <label className="form-field">
          <span className="form-label">Entorno</span>
          <select value={actual.environment || ""} onChange={(e) => cambiar({ environment: e.target.value })}>
            <option value="">Sin entorno</option>
            {ENTORNOS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">Tipo de licencia</span>
          <input maxLength={100} value={actual.license_type || ""} onChange={(e) => cambiar({ license_type: e.target.value })} />
        </label>
        <label className="form-field">
          <span className="form-label">Vencimiento de licencia</span>
          <input type="date" value={actual.license_expires_at || ""} onChange={(e) => cambiar({ license_expires_at: e.target.value })} />
        </label>
        <CampoResponsable valor={actual.responsible_user_id} onChange={(id) => cambiar({ responsible_user_id: id })} usuarios={usuarios} />
        <button className="button button-primary" type="submit" disabled={guardando}>{guardando ? "Guardando…" : "Guardar cambios"}</button>
      </form>
    </article>
  );
}
