import Link from "next/link";

import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import type { DeviceItem, IntegrationItem, SecurityReviewItem, SupportTicketItem } from "@/lib/api";
import { estadoConsola, fechaCorta } from "@/lib/consolas";
import { getDeviceStatusLabel, getReviewStatusLabel, getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { getStatusBadgeClass } from "@/lib/role-utils";

import { ticketsAbiertos } from "./cifras";

export function ConsolasCliente({ items, failed }: { items: IntegrationItem[]; failed: boolean }) {
  return (
    <article className="panel page-stack">
      <AvisoSimulado>Los conectores todavía no contactan las consolas.</AvisoSimulado>
      {failed ? <p className="state-error" role="alert">No se pudieron cargar las consolas.</p> : null}
      {!failed && items.length === 0 ? <div className="empty-state">Este cliente no tiene consolas.</div> : null}
      <div className="card-grid">
        {items.map((item) => (
          <article className="card" key={item.id}>
            <div className="card-header">
              <div className="card-title">
                <strong>{item.name}</strong>
                <span className="card-subtitle">{item.connector_type}</span>
              </div>
              <div className="card-badges">
                <span className={`badge ${estadoConsola(item).badge}`}>{estadoConsola(item).label}</span>
              </div>
            </div>
            <div className="card-meta">
              {item.license_expires_at && (
                <div>
                  <span className="card-label">Vence licencia</span>
                  <span className={item.is_license_expired ? "font-semibold text-[var(--danger)]" : "font-normal text-[var(--text)]"}>{fechaCorta(item.license_expires_at)}</span>
                </div>
              )}
              {item.license_type && (
                <div><span className="card-label">Tipo</span><span>{item.license_type}</span></div>
              )}
            </div>
            <div className="card-actions">
              <Link className="button button-secondary" href={`/dashboard/integrations/${item.id}`}>Ver consola</Link>
            </div>
          </article>
        ))}
      </div>
    </article>
  );
}

const DATO = "text-[0.82rem] text-[var(--muted)]";

export function InventarioCliente({ items, failed, tipo, onTipo }: {
  items: DeviceItem[]; failed: boolean; tipo: string; onTipo: (tipo: string) => void;
}) {
  const tipos = [...new Set(items.map((d) => d.device_type).filter(Boolean))] as string[];
  const filtrados = tipo ? items.filter((d) => d.device_type === tipo) : items;
  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Activos</p><h3>Inventario</h3></div>
        <div className="panel-actions">
          <select aria-label="Tipo de equipo" value={tipo} onChange={(e) => onTipo(e.target.value)}>
            <option value="">Todos los tipos</option>
            {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>
      <div className="table-like">
        <div className="table-row table-head table-row-wide"><span>Hostname</span><span>Tipo</span><span>IP</span><span>Estado</span></div>
        {filtrados.map((device) => (
          <div className="table-row table-row-wide" key={device.id}>
            <span>{device.hostname}</span>
            <span className={DATO}>{device.device_type || "—"}</span>
            <span className={DATO}>{device.ip_address || "—"}</span>
            <span><span className={`badge ${getStatusBadgeClass(device.status)}`}>{getDeviceStatusLabel(device.status)}</span></span>
          </div>
        ))}
        {failed ? <p className="form-error" role="alert">No se pudo cargar el inventario.</p> : filtrados.length === 0 && <div className="empty-state">Sin activos{tipo ? ` de tipo "${tipo}"` : ""}.</div>}
      </div>
    </article>
  );
}

export type FiltroTickets = { status: string; priority: string };

export function TicketsCliente({ items, failed, filtro, onFiltro }: {
  items: SupportTicketItem[]; failed: boolean; filtro: FiltroTickets; onFiltro: (filtro: FiltroTickets) => void;
}) {
  const filtrados = items.filter((t) => (!filtro.status || t.status === filtro.status) && (!filtro.priority || t.priority === filtro.priority));
  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Soporte</p><h3>Tickets{failed ? "" : ` (${ticketsAbiertos(items).length} abiertos)`}</h3></div>
        <div className="panel-actions">
          <select aria-label="Estado" value={filtro.status} onChange={(e) => onFiltro({ ...filtro, status: e.target.value })}>
            <option value="">Todos los estados</option>
            {["open","in_progress","pending","resolved","closed"].map((s) => <option key={s} value={s}>{getTicketStatusLabel(s)}</option>)}
          </select>
          <select aria-label="Prioridad" value={filtro.priority} onChange={(e) => onFiltro({ ...filtro, priority: e.target.value })}>
            <option value="">Todas las prioridades</option>
            {["critical","high","medium","low"].map((p) => <option key={p} value={p}>{getSeverityLabel(p)}</option>)}
          </select>
        </div>
      </div>
      <div className="table-like">
        <div className="table-row table-head table-row-wide"><span>ID</span><span>Título</span><span>Prioridad</span><span>Estado</span></div>
        {filtrados.map((ticket) => (
          <div className="table-row table-row-wide" key={ticket.id}>
            <span className={DATO}>#{ticket.id}</span>
            <span className="text-[0.85rem]">{ticket.title}</span>
            <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
            <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
          </div>
        ))}
        {failed ? <p className="form-error" role="alert">No se pudieron cargar los tickets.</p> : filtrados.length === 0 && <div className="empty-state">Sin tickets con los filtros seleccionados.</div>}
      </div>
    </article>
  );
}

const FILA_REVISION = "!grid-cols-[60px_minmax(0,1fr)_minmax(0,1fr)_120px_minmax(0,1.2fr)_110px]";
const fecha = (valor?: string | null) => valor ? new Date(valor).toLocaleDateString("es-PE") : "—";

export function RevisionesCliente({ clientId, items, failed }: { clientId: number; items: SecurityReviewItem[]; failed: boolean }) {
  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Seguridad</p><h3>Revisiones de seguridad{failed ? "" : ` (${items.filter((r) => r.status === "closed").length} cerradas)`}</h3></div>
        <Link className="button button-ghost" href={`/dashboard/security-reviews?client_id=${clientId}`}>Ver en módulo</Link>
      </div>
      <div className="table-like">
        <div className={`table-row table-head ${FILA_REVISION} max-[1100px]:!hidden`}>
          <span>ID</span><span>Programada</span><span>Ejecutada</span><span>Estado</span><span>Hallazgos</span><span></span>
        </div>
        {failed ? (
          <p className="form-error" role="alert">No se pudieron cargar las revisiones.</p>
        ) : items.length === 0 ? (
          <div className="empty-state">Sin revisiones de seguridad para este cliente.</div>
        ) : items.map((review) => {
          const total = review.findings_count ?? 0;
          const criticos = review.critical_findings_count ?? 0;
          return (
            <div className={`table-row items-center ${FILA_REVISION} max-[1100px]:!grid-cols-[minmax(0,1fr)]`} key={review.id}>
              <span className={DATO}>#{review.id}</span>
              <span className="text-[0.82rem]">{fecha(review.scheduled_at)}</span>
              <span className="text-[0.82rem]">{fecha(review.executed_at)}</span>
              <span><span className={`badge ${getStatusBadgeClass(review.status)}`}>{getReviewStatusLabel(review.status)}</span></span>
              <span className="flex flex-wrap gap-1.5">
                {total === 0 ? (
                  <span className="text-[0.78rem] font-semibold text-[var(--success)]">✓ Sin hallazgos</span>
                ) : (
                  <>
                    <span className="badge !border !border-solid !border-[rgba(59,130,246,0.3)] !bg-[rgba(59,130,246,0.15)] !text-[var(--text)]" title={`${total} hallazgos totales`}>{total}</span>
                    {criticos > 0 && (
                      <span className="badge !border !border-solid !border-[rgba(239,68,68,0.35)] !bg-[rgba(239,68,68,0.18)] !text-[var(--danger)]">{criticos} crítico{criticos > 1 ? "s" : ""}</span>
                    )}
                  </>
                )}
              </span>
              <span><Link className="button button-ghost button-sm" href={`/dashboard/security-reviews/${review.id}`}>Detalle</Link></span>
            </div>
          );
        })}
      </div>
    </article>
  );
}
