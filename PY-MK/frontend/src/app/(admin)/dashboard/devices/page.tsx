"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Server } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { ConfigVisualizer } from "@/components/devices/config-visualizer";
import { AgregarEquipo } from "@/components/devices/inventario/agregar";
import { useReferencias } from "@/components/devices/inventario/datos";
import { Filtros, filtrar, orden, SIN_FILTROS, type FiltrosEquipos } from "@/components/devices/inventario/filtros";
import styles from "@/components/devices/inventario/inventario.module.css";
import { TarjetaEquipo } from "@/components/devices/inventario/tarjeta";
import { texto, tipoDe, TIPOS } from "@/components/devices/inventario/textos";
import { NetworkTopology } from "@/components/devices/network-topology";
import { RenewalReport } from "@/components/devices/renewal-report";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { notifyError } from "@/lib/alerts";
import { exportDevicesXlsx, getDevices, type DeviceItem } from "@/lib/api";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

const VISTAS = [["inventario", "Inventario"], ["topologia", "Topología"], ["config", "Leer configuración"]] as const;
type Vista = (typeof VISTAS)[number][0];

export default function DashboardDevicesPage() {
  return <Suspense fallback={<LoadingState>Cargando equipos…</LoadingState>}><Equipos /></Suspense>;
}

function Equipos() {
  const buscado = useSearchParams().get("buscar") ?? "";
  const sesion = useMemo(() => getStoredUser(), []);
  const esAdmin = sesion ? isAdminRole(sesion.role) : false;
  const referencias = useReferencias(esAdmin);
  const [filtros, setFiltros] = useState<FiltrosEquipos>({ ...SIN_FILTROS, buscar: buscado });
  const [vista, setVista] = useState<Vista>("inventario");
  const [abiertas, setAbiertas] = useState<Vista[]>(["inventario"]);
  const cambiar = (cambio: Partial<FiltrosEquipos>) => setFiltros((f) => ({ ...f, ...cambio }));

  const clienteId = filtros.cliente ? Number(filtros.cliente) : undefined;
  const alcance = { client_id: clienteId, integration_id: filtros.consola ? Number(filtros.consola) : undefined };
  const consulta = useQuery({ queryKey: QK.devices(alcance), queryFn: () => getDevices(alcance) });
  const sinAcceso = consulta.error instanceof ApiError && [401, 403, 404].includes(consulta.error.status);
  const equipos = sinAcceso ? undefined : consulta.data;

  const exportar = useMutation({
    mutationFn: () => exportDevicesXlsx({
      ...alcance, device_status: filtros.estado || undefined,
      device_type: filtros.tipo || undefined, criticality: filtros.criticidad || undefined,
    }),
    onError: (error) => void notifyError("No se pudo exportar", error.message),
  });

  function abrir(v: Vista) {
    setVista(v);
    setAbiertas((a) => (a.includes(v) ? a : [...a, v]));
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div><h2>Dispositivos</h2></div>
        {/* Se oculta sin desmontar: cambiar de vista no borra un equipo a medio escribir. */}
        <div hidden={vista !== "inventario"}><div className="panel-actions">
          {sesion ? (
            <RenewalReport key={sesion.id} viewerId={sesion.id} clients={referencias.clientes} initialClientId={filtros.cliente}
              clientsStatus={referencias.consultaClientes.status} retryClients={() => void referencias.consultaClientes.refetch()} />
          ) : null}
          {esAdmin ? <AgregarEquipo referencias={referencias} /> : null}
          <button className="button button-ghost" type="button" disabled={exportar.isPending} onClick={() => exportar.mutate()}>
            {exportar.isPending ? "Generando…" : "Exportar a Excel"}
          </button>
        </div></div>
      </div>

      <div className="device-view-tabs" role="group" aria-label="Vista de dispositivos">
        {VISTAS.map(([v, nombre]) => (
          <button key={v} type="button" aria-pressed={vista === v} className={vista === v ? "active" : ""} onClick={() => abrir(v)}>
            {nombre}
          </button>
        ))}
      </div>

      {referencias.fallo.length > 0 ? (
        <ErrorState onRetry={() => referencias.fallo.forEach((q) => void q.refetch())} retrying={referencias.fallo.some((q) => q.isFetching)}>
          No se pudieron cargar todos los clientes, sedes o responsables. Pueden faltar nombres.
        </ErrorState>
      ) : null}

      <div hidden={vista !== "inventario"}><div className="page-stack">
        {consulta.isLoading ? <LoadingState>Cargando equipos…</LoadingState> : null}
        {consulta.isError ? (
          <ErrorState onRetry={() => void consulta.refetch()} retrying={consulta.isFetching}>
            {equipos ? "No se pudo actualizar el inventario. Ves los últimos datos recibidos." : consulta.error.message}
          </ErrorState>
        ) : null}
        {/* Los filtros siguen a mano aunque un cliente falle: así se puede elegir otro. */}
        <Filtros equipos={equipos ?? []} filtros={filtros} referencias={referencias} onCambio={cambiar} />
        {equipos ? (
          <Lista equipos={equipos} filtros={filtros} limpiar={() => setFiltros(SIN_FILTROS)} tarjeta={(equipo) => (
            <TarjetaEquipo key={equipo.id} equipo={equipo} referencias={referencias} usuarioId={sesion?.id}
              esAdmin={esAdmin} puedeRetirar={sesion?.role === "super_admin"} />
          )} />
        ) : null}
      </div></div>

      {abiertas.includes("topologia") ? (
        <div hidden={vista !== "topologia"}><div className="page-stack">
          <article className="panel filters-panel topology-client-filter">
            <label htmlFor="topology-client">Cliente</label>
            <select id="topology-client" value={filtros.cliente} onChange={(event) => cambiar({ cliente: event.target.value, consola: "" })}>
              <option value="">Selecciona un cliente</option>
              {referencias.clientes.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
            </select>
          </article>
          <NetworkTopology clientId={clienteId} />
        </div></div>
      ) : null}

      {abiertas.includes("config") ? (
        <div hidden={vista !== "config"}><ConfigVisualizer devices={equipos ?? []} clientId={clienteId} /></div>
      ) : null}
    </section>
  );
}

function Lista({ equipos, filtros, limpiar, tarjeta }: {
  equipos: DeviceItem[]; filtros: FiltrosEquipos; limpiar: () => void; tarjeta: (equipo: DeviceItem) => React.ReactNode;
}) {
  const visibles = filtrar(equipos, filtros);
  const pendientes = equipos.filter((e) => e.status === "pending_review").length;
  const tipos = [...new Set(visibles.map(tipoDe))].sort((a, b) => orden(a) - orden(b));
  const hayFiltros = Object.values(filtros).some(Boolean);
  return (
    <>
      {pendientes > 0 ? (
        <p className="state-panel">{pendientes === 1 ? "1 equipo pendiente" : `${pendientes} equipos pendientes`} de revisión.</p>
      ) : null}
      {visibles.length === 0 ? (
        <EmptyState icon={Server} title={hayFiltros ? "Ningún equipo coincide con los filtros." : "Todavía no hay equipos en el inventario."} />
      ) : null}
      {visibles.length === 0 && hayFiltros ? (
        <div className="panel-actions"><button className="button button-secondary" type="button" onClick={limpiar}>Quitar filtros</button></div>
      ) : null}
      {tipos.map((tipo) => {
        const grupo = visibles.filter((e) => tipoDe(e) === tipo);
        return (
          <section key={tipo} className="category-block">
            <div className="category-head">
              <div className="category-title">
                <h3>{texto(TIPOS, tipo)}</h3>
                <span className="muted-small">{grupo.length === 1 ? "1 equipo" : `${grupo.length} equipos`}</span>
              </div>
            </div>
            <div className={styles.tarjetas}>{grupo.map(tarjeta)}</div>
          </section>
        );
      })}
    </>
  );
}
