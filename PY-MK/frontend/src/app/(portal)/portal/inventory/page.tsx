"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Archive, CheckCircle, Download, Server } from "lucide-react";

import { DeviceItem, exportMyDevicesXlsx, getAllClientSites, getDevices } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { esRechazoDeSesion, SessionExpiredError } from "@/lib/session-expired";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { ErrorState } from "@/components/ui/query-state";
import { filtrar, hayFiltros, resumir, SIN_FILTROS, type FiltrosInventario as Filtros } from "@/components/portal/inventario/datos";
import { FiltrosInventario } from "@/components/portal/inventario/filtros";
import { TablaInventario } from "@/components/portal/inventario/tabla";
import styles from "@/components/portal/inventario/inventario.module.css";

const rechazo = (error: unknown) => error instanceof SessionExpiredError || esRechazoDeSesion(error);

export default function PortalInventoryPage() {
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const cambiar = (cambio: Partial<Filtros>) => setFiltros((actual) => ({ ...actual, ...cambio }));
  const limpiar = () => setFiltros(SIN_FILTROS);
  const [descargando, setDescargando] = useState(false);

  // Las sedes solo sirven para filtrar: si fallan, el inventario se ve completo.
  const sedes = useQuery({ queryKey: QK.allClientSites(), queryFn: () => getAllClientSites() });
  const porSede = filtros.sede ? { site_id: Number(filtros.sede) } : {};
  const { data: allDevices = [], isLoading, isFetching, error, refetch } = useQuery<DeviceItem[]>({
    queryKey: QK.devices(porSede),
    queryFn: () => getDevices(porSede),
  });

  const { kpis, byType, typeOptions, statusOptions } = useMemo(() => resumir(allDevices), [allDevices]);
  const devices = useMemo(() => filtrar(allDevices, filtros), [allDevices, filtros]);
  const sinDatos = isLoading || !!error;
  const valor = (n: number) => (sinDatos ? undefined : n);

  // D-30: el Excel lleva lo mismo que la tabla, con los filtros que se ven elegidos.
  async function descargar() {
    if (descargando) return;
    setDescargando(true);
    try {
      await exportMyDevicesXlsx({
        ...(filtros.sede ? { site_id: Number(filtros.sede) } : {}),
        ...(filtros.estado ? { device_status: filtros.estado } : {}),
        ...(filtros.tipo ? { tipo: filtros.tipo } : {}),
      });
    } catch (err) {
      notifyError("No se pudo descargar el inventario", err instanceof Error ? err.message : "");
    } finally {
      setDescargando(false);
    }
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div><h2>Inventario</h2></div>
        <div className={styles.cabecera}>
          {!sinDatos && <span className={styles.contador}>{kpis.total} dispositivo{kpis.total !== 1 ? "s" : ""}</span>}
          {!sinDatos && devices.length > 0 && (
            <button className="button button-secondary button-sm" type="button" disabled={descargando} onClick={descargar}>
              <Download size={14} aria-hidden="true" /> {descargando ? "Descargando…" : "Descargar Excel"}
            </button>
          )}
        </div>
      </div>

      {kpis.pending > 0 && (
        <div className={styles.aviso}>
          <AlertTriangle size={16} aria-hidden="true" />
          {kpis.pending} equipo{kpis.pending > 1 ? "s" : ""} pendiente{kpis.pending > 1 ? "s" : ""} de revisión. Contacta a tu ejecutivo de Ninja Tech.
        </div>
      )}

      {sedes.isError && (
        <ErrorState onRetry={rechazo(sedes.error) ? undefined : () => void sedes.refetch()} retrying={sedes.isFetching}>
          No se pudieron cargar tus sedes. El inventario se muestra completo, sin filtro por sede.
        </ErrorState>
      )}

      <div className="metrics-grid">
        <StatCard icon={Server} label="Total de equipos" value={valor(kpis.total)} loading={isLoading}
          selected={!filtros.estado && !filtros.tipo} onClick={() => cambiar({ estado: "", tipo: "" })}
          detail={typeOptions.length + (typeOptions.length === 1 ? " tipo" : " tipos")} />
        <StatCard icon={CheckCircle} label="Activos" value={valor(kpis.active)} loading={isLoading}
          selected={filtros.estado === "active"} onClick={() => cambiar({ estado: "active" })}
          detail={kpis.total > 0 ? Math.round((kpis.active / kpis.total) * 100) + "% del total" : "Sin datos"} />
        <StatCard icon={AlertTriangle} label="Pendientes" value={valor(kpis.pending)} loading={isLoading}
          selected={filtros.estado === "pending_review"} onClick={() => cambiar({ estado: "pending_review" })}
          detail="Requieren revisión" />
        <StatCard icon={Archive} label="Retirados" value={valor(kpis.retired)} loading={isLoading}
          selected={filtros.estado === "retired"} onClick={() => cambiar({ estado: "retired" })}
          detail="Fuera de servicio" />
      </div>

      <FiltrosInventario
        filtros={filtros} onChange={cambiar} onLimpiar={limpiar} byType={byType}
        resumen={{ tipos: typeOptions, estados: statusOptions }} sedes={sedes.data}
        mostrando={sinDatos ? "" : `Mostrando ${devices.length} de ${kpis.total} equipos`}
      />

      <article className="panel">
        {error ? (
          <ErrorState onRetry={rechazo(error) ? undefined : () => void refetch()} retrying={isFetching}>No se pudo cargar el inventario.</ErrorState>
        ) : isLoading ? (
          <Skeleton label="Cargando inventario" />
        ) : (
          <TablaInventario equipos={devices} sinEquipos={allDevices.length === 0 && !filtros.sede}
            onQuitarFiltros={hayFiltros(filtros) ? limpiar : undefined} />
        )}
      </article>
    </section>
  );
}
