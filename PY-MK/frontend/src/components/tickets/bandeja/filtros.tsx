import type { DashboardClient, TicketKind } from "@/lib/api";
import { getSeverityLabel } from "@/lib/labels";
import { PRIORIDADES } from "./datos";

export type FiltrosBandeja = { client_id: string; priority: string; date_from: string; date_to: string };

type Props = {
  filtros: FiltrosBandeja;
  onFiltros: (cambio: Partial<FiltrosBandeja>) => void;
  tipo: "" | TicketKind;
  onTipo: (tipo: "" | TicketKind) => void;
  clientes: DashboardClient[];
  puedeVerClientes: boolean;
  periodoValido: boolean;
};

/** Cliente, prioridad, tipo y fechas. Todos con su etiqueta visible. */
export function FiltrosTickets({ filtros, onFiltros, tipo, onTipo, clientes, puedeVerClientes, periodoValido }: Props) {
  return (
    <div className="filtros-tickets">
      <label>Cliente
        <select value={filtros.client_id} disabled={!puedeVerClientes} onChange={(e) => onFiltros({ client_id: e.target.value })}>
          <option value="">Todos</option>
          {clientes.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
        </select>
      </label>
      <label>Prioridad
        <select value={filtros.priority} onChange={(e) => onFiltros({ priority: e.target.value })}>
          <option value="">Todas</option>
          {PRIORIDADES.map((item) => <option key={item} value={item}>{getSeverityLabel(item)}</option>)}
        </select>
      </label>
      <label>Tipo
        <select value={tipo} onChange={(e) => onTipo(e.target.value as "" | TicketKind)}>
          <option value="">Incidencias y cambios</option>
          <option value="incidencia">Solo incidencias</option>
          <option value="cambio">Solo solicitudes de cambio</option>
        </select>
      </label>
      <label>Desde
        <input type="date" aria-invalid={!periodoValido} max={filtros.date_to || undefined} value={filtros.date_from} onChange={(e) => onFiltros({ date_from: e.target.value })} />
      </label>
      <label>Hasta
        <input type="date" aria-invalid={!periodoValido} min={filtros.date_from || undefined} value={filtros.date_to} onChange={(e) => onFiltros({ date_to: e.target.value })} />
      </label>
    </div>
  );
}
