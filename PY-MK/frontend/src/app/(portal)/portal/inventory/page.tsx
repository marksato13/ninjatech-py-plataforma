"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { ConMarca } from "@/components/ui/marca-icono";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Archive, CheckCircle, Monitor, Network, Router, Server } from "lucide-react";

import { DeviceItem, getAllClientSites, getDevices } from "@/lib/api";
import { getDeviceStatusLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { ErrorState } from "@/components/ui/query-state";

// ── Config ───────────────────────────────────────────────────────────────────
const STATUS_COLOR: Record<string, string> = {
  active:         "var(--success)",
  pending_review: "var(--warning)",
  retired:        "var(--muted)",
  unknown:        "var(--muted)",
};

const TYPE_ICON: Record<string, React.ReactNode> = {
  firewall: <Router  size={16} />,
  server:   <Server  size={16} />,
  switch:   <Network size={16} />,
  endpoint: <Monitor size={16} />,
};

function typeIcon(deviceType?: string | null) {
  const key = (deviceType ?? "").toLowerCase();
  for (const [prefix, icon] of Object.entries(TYPE_ICON)) {
    if (key.includes(prefix)) return icon;
  }
  return <Server size={16} />;
}

function typeKey(deviceType?: string | null): string {
  const lower = (deviceType ?? "").toLowerCase();
  if (lower.includes("firewall")) return "Firewall";
  if (lower.includes("server"))   return "Servidor";
  if (lower.includes("switch"))   return "Switch";
  if (lower.includes("endpoint") || lower.includes("pc") || lower.includes("laptop")) return "Equipo de usuario";
  if (lower.includes("printer"))  return "Impresora";
  return deviceType || "Otro";
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function PortalInventoryPage() {
  const [filterType,   setFilterType]   = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterSite,   setFilterSite]   = useState("");

  const { data: sites = [] } = useQuery({
    queryKey: QK.allClientSites(),
    queryFn:  () => getAllClientSites(),
  });

  const { data: allDevices = [], isLoading, isFetching, error, refetch } = useQuery<DeviceItem[]>({
    queryKey: QK.devices(filterSite ? { site_id: Number(filterSite) } : {}),
    queryFn:  () => getDevices(filterSite ? { site_id: Number(filterSite) } : {}),
  });

  // ── All computed from one pass ────────────────────────────────────────────
  const { kpis, byType, typeOptions } = useMemo(() => {
    let active = 0, pending = 0, retired = 0;
    const typeMap: Record<string, number> = {};

    for (const d of allDevices) {
      if (d.status === "active")         active++;
      if (d.status === "pending_review") pending++;
      if (d.status === "retired")        retired++;
      const t = typeKey(d.device_type);
      typeMap[t] = (typeMap[t] ?? 0) + 1;
    }

    return {
      kpis:        { total: allDevices.length, active, pending, retired },
      byType:      typeMap,
      typeOptions:  Object.keys(typeMap).sort(),
    };
  }, [allDevices]);

  const devices = useMemo(() =>
    allDevices.filter((d) => {
      if (filterStatus && d.status !== filterStatus) return false;
      if (filterType   && typeKey(d.device_type) !== filterType) return false;
      return true;
    }),
  [allDevices, filterStatus, filterType]);

  const hasPending = kpis.pending > 0;
  const sinDatos = isLoading || !!error;
  const statusOptions = [...new Set(allDevices.map((d) => d.status))].sort();

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div><h2>Inventario</h2></div>
        <span style={{ color: "var(--muted)", fontSize: "0.88rem" }}>{sinDatos ? "—" : kpis.total} dispositivo{kpis.total !== 1 ? "s" : ""}</span>
      </div>

      {/* Warning banner */}
      {hasPending && (
        <div style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "12px 18px", borderRadius: 12,
          background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.28)",
          color: "var(--warning)", fontSize: "0.88rem", fontWeight: 600,
        }}>
          <AlertTriangle size={16} />
          {kpis.pending} equipo{kpis.pending > 1 ? "s" : ""} pendiente{kpis.pending > 1 ? "s" : ""} de revisión — contacta a tu ejecutivo de Ninja Tech
        </div>
      )}

      <div className="metrics-grid">
        <StatCard icon={Server} label="Total de equipos" value={sinDatos ? undefined : kpis.total} loading={isLoading}
          selected={!filterStatus && !filterType} onClick={() => { setFilterStatus(""); setFilterType(""); }}
          detail={typeOptions.length + (typeOptions.length === 1 ? " tipo" : " tipos")} />
        <StatCard icon={CheckCircle} label="Activos" value={sinDatos ? undefined : kpis.active} loading={isLoading}
          selected={filterStatus === "active"} onClick={() => setFilterStatus("active")}
          detail={kpis.total > 0 ? Math.round((kpis.active / kpis.total) * 100) + "% del total" : "Sin datos"} />
        <StatCard icon={AlertTriangle} label="Pendientes" value={sinDatos ? undefined : kpis.pending} loading={isLoading}
          selected={filterStatus === "pending_review"} onClick={() => setFilterStatus("pending_review")}
          detail="Requieren revisión" />
        <StatCard icon={Archive} label="Retirados" value={sinDatos ? undefined : kpis.retired} loading={isLoading}
          selected={filterStatus === "retired"} onClick={() => setFilterStatus("retired")}
          detail="Fuera de servicio" />
      </div>

      {/* Type breakdown strip */}
      {Object.keys(byType).length > 0 && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([type, count]) => (
            <button
              key={type}
              type="button"
              aria-pressed={filterType === type}
              onClick={() => setFilterType(filterType === type ? "" : type)}
              style={{
                display: "flex", alignItems: "center", gap: 8,
                padding: "8px 16px", borderRadius: 10,
                background: filterType === type ? "var(--primary)" : "var(--panel)",
                border: `1px solid ${filterType === type ? "var(--primary)" : "var(--line)"}`,
                color: filterType === type ? "#fff" : "var(--text)",
                cursor: "pointer", fontSize: "0.82rem", fontWeight: 500,
                transition: "background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease",
              }}
            >
              <span style={{ opacity: 0.8 }}>{typeIcon(type)}</span>
              {type}
              <span style={{
                background: filterType === type ? "rgba(255,255,255,0.25)" : "var(--row)",
                borderRadius: 20, padding: "0 7px",
                fontSize: "0.72rem", fontWeight: 700,
              }}>
                {count}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Filters */}
      <article className="panel filters-panel">
        <div className="filters-grid">
          <select aria-label="Filtrar por estado" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="">Todos los estados</option>
            {statusOptions.map((st) => <option key={st} value={st}>{getDeviceStatusLabel(st)}</option>)}
          </select>
          <select aria-label="Filtrar por tipo" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
            <option value="">Todos los tipos</option>
            {typeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {sites.length > 1 && (
            <select aria-label="Filtrar por sede" value={filterSite} onChange={(e) => setFilterSite(e.target.value)}>
              <option value="">Todas las sedes</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          {(filterStatus || filterType || filterSite) && (
            <button className="button button-ghost" type="button" onClick={() => { setFilterStatus(""); setFilterType(""); setFilterSite(""); }}>
              Limpiar
            </button>
          )}
        </div>
        <span style={{ color: "var(--muted)", fontSize: "0.78rem" }}>
          {sinDatos ? "" : `Mostrando ${devices.length} de ${kpis.total} equipos`}
        </span>
      </article>

      {/* Table */}
      <article className="panel">
        {error ? (
          <ErrorState onRetry={() => void refetch()} retrying={isFetching}>No se pudo cargar el inventario.</ErrorState>
        ) : isLoading ? (
          <Skeleton label="Cargando inventario" />
        ) : devices.length === 0 ? (
          <EmptyState
            icon={Server}
            title={allDevices.length === 0 && !filterSite ? "Aún no hay equipos registrados" : "Ningún equipo con estos filtros"}
            description="Aquí aparecerán los dispositivos que tu equipo de soporte registre en cada sede."
            action={filterStatus || filterType || filterSite ? {
              label: "Limpiar filtros",
              onClick: () => { setFilterStatus(""); setFilterType(""); setFilterSite(""); },
            } : undefined}
          />
        ) : (
          <div className="table-like">
            <div className="table-row table-head !grid-cols-[24px_minmax(0,1fr)_150px_minmax(0,160px)_150px] max-[900px]:!grid-cols-[24px_minmax(0,1fr)] max-[900px]:[&>:nth-child(n+3)]:col-start-2 max-[900px]:!hidden">
              <span></span>
              <span>Nombre del equipo</span>
              <span>Tipo</span>
              <span>Marca / Modelo</span>
              <span>Estado</span>
            </div>
            {devices.map((device) => {
              const color = STATUS_COLOR[device.status] ?? "var(--muted)";
              return (
                <div
                  className="table-row !grid-cols-[24px_minmax(0,1fr)_150px_minmax(0,160px)_150px] max-[900px]:!grid-cols-[24px_minmax(0,1fr)] max-[900px]:[&>:nth-child(n+3)]:col-start-2 [overflow-wrap:anywhere]"
                  key={device.id}
                >
                  <span style={{ color, display: "flex", alignItems: "center" }}>
                    {typeIcon(device.device_type)}
                  </span>
                  <span>
                    <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{device.hostname}</div>
                  </span>
                  <span className="muted-small">{typeKey(device.device_type)}</span>
                  <span style={{ fontSize: "0.82rem" }}>
                    {device.vendor && <div><ConMarca nombre={device.vendor} size={14} /></div>}
                    {device.model  && <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>{device.model}</div>}
                    {!device.vendor && !device.model && <span style={{ color: "var(--muted)" }}>—</span>}
                  </span>
                  <span>
                    <span style={{
                      display: "inline-flex", alignItems: "center", gap: 5,
                      fontSize: "0.75rem", fontWeight: 600,
                    }}>
                      <span style={{ color }}>{getDeviceStatusLabel(device.status)}</span>
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </article>
    </section>
  );
}
