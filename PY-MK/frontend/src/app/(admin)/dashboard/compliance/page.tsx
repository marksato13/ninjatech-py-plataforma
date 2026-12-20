"use client";

import { useState } from "react";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, ClipboardList, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getClients } from "@/lib/api/clients";
import { exportComplianceSoaXlsx, getComplianceSoa, type ControlStatus } from "@/lib/api/compliance";
import { notifyError } from "@/lib/alerts";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";

import { Declaration } from "./declaration";

function Retry({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="state-panel" role="alert">
      <p>{message}</p>
      <Button variant="secondary" onClick={() => retry()}>Reintentar</Button>
    </div>
  );
}

export default function CompliancePage() {
  const { nivelDeRuta, cargado } = useMiAcceso();
  const fetchingAccess = useIsFetching({ queryKey: QK.myAccess() });
  const queryClient = useQueryClient();
  const user = getStoredUser();
  const role = user?.role ?? "";
  const level = nivelDeRuta("/dashboard/compliance");
  if (!cargado) {
    return fetchingAccess
      ? <p role="status">Comprobando permisos…</p>
      : <Retry message="No se pudo verificar tu acceso." retry={() => queryClient.invalidateQueries({ queryKey: QK.myAccess() })} />;
  }
  if ((!isAdminRole(role) && role !== "collaborator") || (level !== "write" && level !== "read")) {
    return <p role="alert">No tienes acceso a los controles del SGSI.</p>;
  }
  function viewerFor(...routes: string[]) {
    const allowed = routes.every(route => {
      const access = nivelDeRuta(route);
      return access === "read" || access === "write";
    });
    return allowed ? user?.id : undefined;
  }
  const portalViewerId = isAdminRole(role) ? viewerFor("/dashboard/clients", "/dashboard/users") : undefined;
  return (
    <ClientControls key={user?.id} canEdit={isAdminRole(role) && level === "write"}
      inventoryViewerId={viewerFor("/dashboard/devices")} ticketViewerId={viewerFor("/dashboard/support-tickets")}
      reviewViewerId={viewerFor("/dashboard/security-reviews")} portalViewerId={portalViewerId} />
  );
}

type AccessProps = {
  canEdit: boolean;
  inventoryViewerId?: number;
  ticketViewerId?: number;
  reviewViewerId?: number;
  portalViewerId?: number;
};

function ClientControls(access: AccessProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<ControlStatus | null>(null);
  const clients = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  const client = clients.data?.find(item => item.id === selected);
  const locked = !!client && access.canEdit && editing !== null;
  const [exporting, setExporting] = useState(false);

  async function exportar(clientId: number) {
    setExporting(true);
    try {
      await exportComplianceSoaXlsx(clientId);
    } catch (err) {
      notifyError("No se pudo exportar la declaración", err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="page-stack">
      <header className="section-heading">
        <div>
          <h2>Controles del SGSI</h2>
          <p className="muted-small">Declaración de aplicabilidad (SoA){!access.canEdit && " · Solo lectura"}</p>
        </div>
        {clients.isSuccess && clients.data.length > 0 && (
          <label className="form-field form-field--inline max-w-full">
            <span className="form-label">Cliente</span>
            <select className="input" value={client?.id ?? ""} disabled={locked} onChange={event => {
              setSelected(Number(event.target.value));
              setEditing(null);
            }}>
              <option value="" disabled>Elige un cliente</option>
              {clients.data.map(item => <option key={item.id} value={item.id}>{item.company_name}</option>)}
            </select>
          </label>
        )}
        {client && (
          <Button variant="secondary" loading={exporting} onClick={() => void exportar(client.id)}>
            <Download size={14} /> Exportar a Excel
          </Button>
        )}
      </header>
      {clients.isPending ? <p role="status">Cargando clientes…</p>
        : clients.isError ? <Retry message="No se pudieron cargar los clientes." retry={clients.refetch} />
        : !clients.data.length ? <EmptyState icon={Building2} title="Sin clientes disponibles" description="Pide al administrador que revise tu asignación de clientes." />
        : !client ? <EmptyState icon={ClipboardList} title="Elige un cliente para consultar sus controles" description="Verás el estado de cada control del Anexo A y el porcentaje de cumplimiento del cliente." />
        : <ClientSoa key={client.id} clientId={client.id} {...access}
            editing={locked ? editing : null} setEditing={setEditing} />}
    </section>
  );
}

function ClientSoa({ clientId, editing, setEditing, ...access }: AccessProps & {
  clientId: number;
  editing: ControlStatus | null;
  setEditing: (control: ControlStatus | null) => void;
}) {
  const query = useQuery({
    queryKey: QK.complianceSoa(clientId),
    queryFn: () => getComplianceSoa(clientId),
    retry: false,
    refetchOnReconnect: !editing,
  });

  if (query.isPending) return <p role="status">Cargando controles…</p>;
  if (query.isError || query.data.client_id !== clientId) {
    return <Retry message="No se pudo cargar la declaración del cliente." retry={query.refetch} />;
  }
  if (!query.data.controls.length) {
    return <EmptyState icon={ClipboardList} title="El catálogo aún no tiene controles" description="Solicita al administrador la carga del Anexo A." />;
  }
  return (
    <Declaration
      summary={query.data}
      {...access}
      refreshing={query.isFetching}
      editing={editing}
      setEditing={setEditing}
    />
  );
}
