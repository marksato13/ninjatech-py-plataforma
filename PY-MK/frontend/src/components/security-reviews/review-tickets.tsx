import type { SupportTicketItem } from "@/lib/api";
import { getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { getStatusBadgeClass } from "@/lib/role-utils";

export function ReviewTickets({ tickets, failed }: { tickets: SupportTicketItem[]; failed: boolean }) {
  return (
    <article className="panel">
      <div className="panel-head"><div><p className="eyebrow">Soporte</p><h3>Tickets generados</h3></div><span className="muted-small">{failed ? "—" : `${tickets.length} tickets`}</span></div>
      {failed ? (
        <p className="form-error" role="alert">No se pudieron cargar los tickets de esta revisión.</p>
      ) : tickets.length === 0 ? (
        <div className="empty-state">Sin tickets. Los tickets se generan desde hallazgos críticos/altos.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head table-row-wide"><span>ID</span><span>Título</span><span>Prioridad</span><span>Estado</span></div>
          {tickets.map((ticket) => (
            <div className="table-row table-row-wide" key={ticket.id}>
              <span>#{ticket.id}</span>
              <span className="text-[0.88rem]">{ticket.title}</span>
              <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
              <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
