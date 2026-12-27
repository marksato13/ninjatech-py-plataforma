import { AlertTriangle, CheckCircle2, Clock, Ticket as TicketIcon } from "lucide-react";
import type { ticketStats } from "@/lib/dashboard-filters";
import s from "./bandeja.module.css";

/** Las cuatro cifras de la bandeja. Abarcan todos los estados con los filtros elegidos. */
export function ResumenTickets({ stats }: { stats: ReturnType<typeof ticketStats> }) {
  return (
    <div className="metrics-grid">
      <article className="metric-card panel">
        <div className="row-center">
          <TicketIcon size={16} className={`${s.icono} ${s.iconoPrincipal}`} aria-hidden />
          <span className="eyebrow m-0">Tickets totales</span>
        </div>
        <strong className={s.cifra}>{stats.total}</strong>
        <span className="muted-small">
          {stats.open_count} sin resolver · {stats.closed_count} resueltos o cerrados
        </span>
      </article>

      <article className="metric-card panel">
        <div className="row-center">
          <AlertTriangle size={16} className={`${s.icono} ${s.iconoAviso}`} aria-hidden />
          <span className="eyebrow m-0">Sin resolver</span>
        </div>
        <strong className={`${s.cifra} ${stats.open_count > 0 ? s.cifraAviso : s.cifraBien}`}>{stats.open_count}</strong>
        <span className="muted-small">
          {stats.by_priority.critical ? `${stats.by_priority.critical} críticos · ` : ""}
          {stats.by_priority.high ? `${stats.by_priority.high} altos` : "sin prioridad alta"}
        </span>
      </article>

      <article className="metric-card panel">
        <div className="row-center">
          <CheckCircle2 size={16} className={`${s.icono} ${s.iconoBien}`} aria-hidden />
          <span className="eyebrow m-0">Resueltos o cerrados</span>
        </div>
        <strong className={`${s.cifra} ${s.cifraBien}`}>{stats.closed_count}</strong>
        <span className="muted-small">
          {stats.total > 0 ? `${Math.round((stats.closed_count / stats.total) * 100)}% del total` : "—"}
        </span>
      </article>

      <article className="metric-card panel">
        <div className="row-center">
          <Clock size={16} className={`${s.icono} ${s.iconoPrincipal}`} aria-hidden />
          <span className="eyebrow m-0">Tiempo medio</span>
        </div>
        <strong className={s.cifra}>{stats.avg_resolution_hours != null ? `${stats.avg_resolution_hours}h` : "—"}</strong>
        <span className="muted-small">Resolución promedio</span>
      </article>
    </div>
  );
}
