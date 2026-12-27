import { Inbox } from "lucide-react";
import type { SupportTicketItem } from "@/lib/api";
import { AvisoGarantia, BadgeFase, BadgeTipo } from "@/components/tickets/solicitud-cambio";
import { EmptyState } from "@/components/ui/empty-state";
import { getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { hoursOpen, isOverdue, matchesStatus, TICKET_VIEWS, viewLabel } from "./datos";
import s from "./bandeja.module.css";

/** Pestañas por estado con su número y los tickets fuera de plazo. */
export function PestanasEstado({ tickets, activo, onEstado }: { tickets: SupportTicketItem[]; activo: string; onEstado: (estado: string) => void }) {
  return (
    <div className="tab-list" role="group" aria-label="Estado del ticket">
      {TICKET_VIEWS.map((estado) => {
        const matching = tickets.filter((ticket) => matchesStatus(ticket, estado));
        const vencidos = matching.filter(isOverdue).length;
        return (
          <button key={estado} className={`tab ${activo === estado ? "tab-active" : ""}`} type="button" aria-pressed={activo === estado} onClick={() => onEstado(estado)}>
            {viewLabel(estado)}
            {matching.length > 0 && <span className={`pill ${s.contador}`}>{matching.length}</span>}
            {vencidos > 0 && <span className={s.fueraDePlazo}>{vencidos} fuera de plazo</span>}
          </button>
        );
      })}
    </div>
  );
}

type Seleccion = { allSelected: boolean; toggleAll: () => void; isSelected: (id: number) => boolean; toggle: (id: number) => void };

type Props = {
  tickets: SupportTicketItem[];
  estado: string;
  /** `periodo` falso: las fechas no son válidas. */
  periodo: boolean;
  cargando: boolean;
  fallo: boolean;
  onReintentar: () => void;
  onAbrir: (id: number) => void;
  onCrear: () => void;
  seleccion: Seleccion | null;
  nombres: { cliente: (id: number) => string; linea: (id?: number | null) => string | undefined; sistema: (id?: number | null) => string | null };
};

/** La tabla de tickets con sus cuatro estados: fechas no válidas, fallo, carga y vacío. */
export function ListaTickets({ tickets, estado, periodo, cargando, fallo, onReintentar, onAbrir, onCrear, seleccion, nombres }: Props) {
  return (
    <article className="panel">
      <div className="table-like">
        {periodo && !cargando && !fallo && <p className="muted-small" role="status">{viewLabel(estado)} · {tickets.length} {tickets.length === 1 ? "ticket" : "tickets"}</p>}
        <div className="table-row table-row-tickets table-head">
          {seleccion ? <input type="checkbox" checked={seleccion.allSelected} onChange={seleccion.toggleAll} aria-label="Seleccionar todos los tickets" /> : <span />}
          <span>ID</span><span>Título</span><span>Cliente</span><span>Prioridad</span><span>Tiempo abierto</span><span>Estado</span>
        </div>
        {!periodo ? <p className="form-error" role="alert">La fecha final debe ser igual o posterior a la inicial.</p>
          : fallo ? (
            <p className="form-error" role="alert">
              No se pudieron cargar los tickets o sus líneas.{" "}
              <button type="button" className="button button-ghost button-sm" onClick={onReintentar}>Reintentar</button>
            </p>
          )
          : cargando ? <p role="status">Cargando tickets…</p>
          : tickets.length === 0 ? (
            <EmptyState icon={Inbox} title="Sin coincidencias" description={`No hay tickets en «${viewLabel(estado)}» con los filtros elegidos.`} action={{ label: "Crear ticket", onClick: onCrear }} />
          ) : tickets.map((ticket) => <FilaTicket key={ticket.id} ticket={ticket} seleccion={seleccion} onAbrir={onAbrir} nombres={nombres} />)}
      </div>
    </article>
  );
}

function FilaTicket({ ticket, seleccion, onAbrir, nombres }: { ticket: SupportTicketItem; seleccion: Seleccion | null; onAbrir: (id: number) => void; nombres: Props["nombres"] }) {
  const vencido = isOverdue(ticket);
  const linea = nombres.linea(ticket.line_id);
  const sistema = nombres.sistema(ticket.system_id);
  return (
    <div className={`table-row table-row-tickets ${s.fila} ${vencido ? s.filaVencida : ""}`}>
      {seleccion ? <input type="checkbox" checked={seleccion.isSelected(ticket.id)} onChange={() => seleccion.toggle(ticket.id)} aria-label={`Seleccionar ticket ${ticket.id}`} /> : <span />}
      <span className="muted-small">#{ticket.id}</span>
      <span className={s.celdaTitulo}>
        <button className={`button button-ghost ${s.botonTitulo}`} type="button" onClick={() => onAbrir(ticket.id)}>{ticket.title}</button>
        <span className={s.etiquetas}>
          <BadgeTipo kind={ticket.kind} />
          {linea ? <span className="tag">{linea}</span> : null}
          {sistema ? <span className="badge badge-draft">{sistema}</span> : null}
          {ticket.kind === "cambio" ? <BadgeFase ticket={ticket} /> : <AvisoGarantia ticket={ticket} />}
        </span>
      </span>
      <span className="muted-small">{nombres.cliente(ticket.client_id)}</span>
      <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
      <span className={s.tiempo}>
        {vencido ? <span className={`badge badge-rejected ${s.vencido}`}>Fuera de plazo · {hoursOpen(ticket)}</span> : <span className="muted-small">{hoursOpen(ticket)}</span>}
      </span>
      <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
    </div>
  );
}
