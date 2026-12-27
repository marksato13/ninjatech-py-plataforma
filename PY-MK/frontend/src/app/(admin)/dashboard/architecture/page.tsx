"use client";

import { useIsFetching, useMutation, useQuery } from "@tanstack/react-query";
import { Layers, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getArchitectureModels, getClients, getMisMenus, syncArchitectureTechnology } from "@/lib/api";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { NuevoModelo } from "./editor";
import { ModelBrowser } from "./model-browser";

export default function ArchitecturePage() {
  const { cargado, nivelDeRuta } = useMiAcceso();
  const checking = useIsFetching({ queryKey: QK.myAccess() });
  const menus = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000, retry: false });
  if (menus.isPending || (!cargado && checking > 0)) return <p role="status">Verificando tus permisos…</p>;
  if (menus.isError || !cargado) return (
    <div className="state-panel stack-row" role="alert">
      No se pudieron comprobar tus permisos de arquitectura.
      <Button variant="secondary" onClick={() => window.location.reload()}>Reintentar</Button>
    </div>
  );

  const { staff, blocked, role } = menus.data;
  const isBlocked = (path: string) => blocked.some(prefix => path === prefix || path.startsWith(prefix + "/"));
  function canRead(path: string) {
    const level = nivelDeRuta(path);
    return (level === "read" || level === "write") && staff?.includes(path) === true && !isBlocked(path);
  }
  if (!["super_admin", "admin", "collaborator"].includes(role) || !canRead("/dashboard/architecture")) {
    return <p className="state-panel" role="alert">Arquitectura empresarial no está disponible para tu perfil.</p>;
  }

  const scope = JSON.stringify([role, QK.navMe()]);
  const sources = ["/dashboard/devices", "/dashboard/clients", "/dashboard/integrations", "/dashboard/services"];
  const canSync = (role === "admin" || role === "super_admin") && nivelDeRuta("/dashboard/architecture") === "write"
    && sources.every(path => nivelDeRuta(path) !== "none" && !isBlocked(path));
  const canWrite = (role === "admin" || role === "super_admin") && nivelDeRuta("/dashboard/architecture") === "write";
  return <ArchitectureList key={scope} scope={scope} canReadClients={canRead("/dashboard/clients")} canSync={canSync}
    canWrite={canWrite} />;
}

function ArchitectureList({ scope, canReadClients, canSync, canWrite }: {
  scope: string; canReadClients: boolean; canSync: boolean; canWrite: boolean;
}) {
  const models = useQuery({
    queryKey: [...QK.architectureModels(), scope], queryFn: getArchitectureModels, retry: false,
  });
  const sync = useMutation({
    mutationFn: syncArchitectureTechnology,
    retry: false,
    onSuccess: async () => { await models.refetch(); },
  });
  // Para crear un modelo hace falta elegir cliente, aunque todavía no haya ninguno.
  const loadNames = canReadClients && models.isSuccess && (models.data.length > 0 || canWrite);
  const clients = useQuery({
    queryKey: [...QK.clients(), "architecture", scope], queryFn: getClients, enabled: loadNames, retry: false,
  });
  const refreshing = models.isFetching || (loadNames && clients.isFetching);
  function refresh() {
    void models.refetch();
    if (loadNames) void clients.refetch();
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <h2>Arquitectura empresarial</h2>
        <div className="panel-actions">
          {canWrite && models.isSuccess && clients.isSuccess && <NuevoModelo clients={clients.data} onCambio={() => models.refetch()} />}
          <Button variant="secondary" loading={refreshing} onClick={refresh}>
            <RefreshCw size={16} aria-hidden="true" />
            {refreshing ? "Actualizando…" : models.isError ? "Reintentar" : "Actualizar"}
          </Button>
        </div>
      </div>

      {models.isPending && <p role="status">Cargando modelos de arquitectura…</p>}
      {models.isError && (
        <p className="state-panel" role="alert">
          {models.error instanceof ApiError && models.error.status === 403
            ? "No tienes permiso para consultar los modelos de arquitectura."
            : "No se pudieron cargar los modelos de arquitectura. Vuelve a intentarlo."}
        </p>
      )}
      {models.isSuccess && (models.data.length === 0 ? (
        <EmptyState icon={Layers} title="No hay modelos disponibles"
          description={canWrite ? "Crea el primero con «Nuevo modelo»: eliges el cliente y después añades sus elementos."
            : "Cuando el equipo registre un modelo para tus clientes, podrás consultar sus capas aquí."} />
      ) : (
        <>
          {loadNames && clients.isError && (
            <div className="state-panel stack-row" role="alert">
              No se pudieron cargar los nombres de los clientes. Se muestran sus identificadores.
              <Button variant="ghost" loading={clients.isFetching} onClick={() => void clients.refetch()}>
                Reintentar
              </Button>
            </div>
          )}
          <ModelBrowser models={models.data} clients={loadNames && clients.isSuccess ? clients.data : []}
            sync={canSync ? sync : undefined} canWrite={canWrite} onCambio={() => models.refetch()} />
        </>
      ))}
    </section>
  );
}
