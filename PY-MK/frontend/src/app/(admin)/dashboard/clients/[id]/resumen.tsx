import type { ReactNode } from "react";
import { AlertTriangle, Server, Shield, Ticket, TrendingUp } from "lucide-react";

import type { ClientServiceItem, DeviceItem, IntegrationItem, SupportTicketItem } from "@/lib/api";
import { consolaConectada } from "@/lib/consolas";
import { getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { getStatusBadgeClass } from "@/lib/role-utils";

import { plural, ticketsAbiertos } from "./cifras";

type Tono = "success" | "warning" | "danger" | "muted";
const TONO: Record<Tono, string> = {
  success: "text-[var(--success)]", warning: "text-[var(--warning)]", danger: "text-[var(--danger)]", muted: "text-[var(--muted)]",
};

/** Una lista de la ficha: ausente si la persona no tiene acceso a ese módulo. */
type Lista<T> = { items: T[]; failed: boolean } | undefined;

function Cifra({ icono, titulo, valor, tono, detalle, alerta }: {
  icono: ReactNode; titulo: string; valor: ReactNode; tono: Tono; detalle: string; alerta?: Tono;
}) {
  return (
    <article className="metric-card panel">
      <div className="flex items-center gap-2">{icono}<span className="eyebrow !m-0">{titulo}</span></div>
      <strong className={`!text-[2rem] ${TONO[tono]}`}>{valor}</strong>
      <span className={`text-[0.8rem] ${alerta ? `font-semibold ${TONO[alerta]}` : TONO.muted}`}>{detalle}</span>
    </article>
  );
}

export function Resumen({ equipos, tickets, consolas, servicios, children, onVerTickets }: {
  equipos: Lista<DeviceItem>; tickets: Lista<SupportTicketItem>; consolas: Lista<IntegrationItem>; servicios: Lista<ClientServiceItem>;
  children: ReactNode; onVerTickets: () => void;
}) {
  const hoy = new Date().toLocaleDateString("en-CA");
  const fallos = [equipos?.failed && "los equipos", tickets?.failed && "los tickets", servicios?.failed && "los servicios"].filter(Boolean).join(", ");
  const abiertos = ticketsAbiertos(tickets?.items ?? []);
  const urgentes = abiertos.filter((t) => t.priority === "critical" || t.priority === "high").length;
  const conectadas = (consolas?.items ?? []).filter(consolaConectada).length;
  const pendientes = (equipos?.items ?? []).filter((d) => d.status === "pending_review").length;
  const vencidos = (servicios?.items ?? []).filter((s) => s.ends_at && s.ends_at < hoy).length;
  const avisos = [
    abiertos.length > 0 && plural(abiertos.length, "ticket abierto", "tickets abiertos"),
    pendientes > 0 && plural(pendientes, "activo pendiente", "activos pendientes"),
    vencidos > 0 && plural(vencidos, "servicio vencido", "servicios vencidos"),
  ].filter(Boolean);

  return (
    <>
      {fallos ? <p className="form-error" role="alert">No se pudieron cargar {fallos}. Las cifras con «—» no están disponibles.</p> : null}
      {avisos.length > 0 && (
        <div className="flex items-center gap-2.5 rounded-xl border border-solid border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.10)] px-[18px] py-3 text-[0.88rem] font-semibold text-[var(--text)]">
          <AlertTriangle size={16} aria-hidden="true" className="shrink-0 text-[var(--danger)]" />
          {avisos.join(" · ")}
        </div>
      )}
      {children}
      <div className="metrics-grid">
        {equipos && (
          <Cifra icono={<Server size={16} aria-hidden="true" className="text-[var(--primary)] opacity-70" />} titulo="Equipos registrados"
            valor={equipos.failed ? "—" : equipos.items.length} tono={equipos.items.length > 0 ? "success" : "muted"}
            detalle={equipos.failed ? "Sin datos" : pendientes > 0 ? plural(pendientes, "pendiente de revisión", "pendientes de revisión") : "Sin pendientes"}
            alerta={pendientes > 0 ? "warning" : undefined} />
        )}
        {tickets && (
          <Cifra icono={<Ticket size={16} aria-hidden="true" className="text-[var(--warning)] opacity-70" />} titulo="Tickets abiertos"
            valor={tickets.failed ? "—" : abiertos.length} tono={tickets.failed ? "muted" : abiertos.length === 0 ? "success" : abiertos.length <= 3 ? "warning" : "danger"}
            detalle={tickets.failed ? "Sin datos" : abiertos.length === 0 ? "Sin incidencias abiertas" : `${urgentes} de alta prioridad`} />
        )}
        {consolas && (
          <Cifra icono={<Shield size={16} aria-hidden="true" className="text-[var(--security)] opacity-70" />} titulo="Consolas conectadas"
            valor={consolas.failed ? "—" : conectadas} tono={conectadas > 0 ? "success" : "muted"}
            detalle={consolas.failed ? "No se pudo cargar" : `${consolas.items.length} en total, datos simulados`} />
        )}
        {servicios && (
          <Cifra icono={<TrendingUp size={16} aria-hidden="true" className="text-[var(--success)] opacity-70" />} titulo="Servicios contratados"
            valor={servicios.failed ? "—" : servicios.items.length} tono={servicios.failed ? "muted" : vencidos > 0 ? "danger" : "success"}
            detalle={servicios.failed ? "Sin datos" : vencidos > 0 ? plural(vencidos, "vencido", "vencidos") : plural(servicios.items.length, "activo", "activos")}
            alerta={vencidos > 0 ? "danger" : undefined} />
        )}
      </div>

      {abiertos.length > 0 && (
        <article className="panel">
          <div className="panel-head">
            <div><p className="eyebrow">Soporte</p><h3>Tickets abiertos recientes</h3></div>
            <button className="button button-ghost" type="button" onClick={onVerTickets}>Ver todos</button>
          </div>
          <div className="table-like">
            <div className="table-row table-head !grid-cols-[70px_minmax(0,1fr)_120px_130px] max-[760px]:!hidden">
              <span>ID</span><span>Título</span><span>Prioridad</span><span>Estado</span>
            </div>
            {abiertos.slice(0, 5).map((ticket) => (
              <div className="table-row items-center !grid-cols-[70px_minmax(0,1fr)_120px_130px] max-[760px]:!grid-cols-[minmax(0,1fr)]" key={ticket.id}>
                <span>#{ticket.id}</span>
                <span className="text-[0.85rem]">{ticket.title}</span>
                <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
                <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
              </div>
            ))}
          </div>
        </article>
      )}
    </>
  );
}
