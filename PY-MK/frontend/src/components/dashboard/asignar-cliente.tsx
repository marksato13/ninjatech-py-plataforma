"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { assignProjectClient, type DashboardClient, type ProjectItem } from "@/lib/api";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";

type Props = {
  projectId: number;
  clients: DashboardClient[];
  error: boolean;
  onAssigned: (project: ProjectItem) => void;
};

/** Un proyecto puede nacer sin cliente. Asignarlo abre el portal a esa empresa, y no se puede cambiar. */
export function AsignarCliente({ projectId, clients, error, onAssigned }: Props) {
  const qc = useQueryClient();
  const [clientId, setClientId] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function asignar(e: FormEvent) {
    e.preventDefault();
    const cliente = clients.find((c) => c.id === Number(clientId));
    if (!cliente) return;
    const ok = await confirmAction({
      title: `¿Asignar a ${cliente.company_name}?`,
      text: "Verá en su portal este proyecto y lo que ya esté publicado para el cliente. Después no se puede cambiar de cliente.",
      confirmText: "Asignar cliente",
    });
    if (!ok) return;
    setGuardando(true);
    try {
      onAssigned(await assignProjectClient(projectId, cliente.id));
      notifySuccess("Cliente asignado");
    } catch (err) {
      notifyError("No se pudo asignar el cliente", err instanceof Error ? err.message : undefined);
    } finally {
      qc.invalidateQueries({ queryKey: QK.projects() });
      setGuardando(false);
    }
  }

  return (
    <form className="entity-form !mb-4" onSubmit={asignar}>
      <p className="muted-small !m-0">
        Este proyecto no tiene cliente, así que nadie lo ve en el portal.
      </p>
      {error ? (
        <p className="form-error" role="alert">No se pudieron cargar los clientes.</p>
      ) : (
        <>
          <select aria-label="Cliente del proyecto" value={clientId} onChange={(e) => setClientId(e.target.value)} required>
            <option value="">Selecciona un cliente</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={guardando || !clientId}>Asignar cliente</button>
          </div>
        </>
      )}
    </form>
  );
}
