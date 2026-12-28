import { useState } from "react";
import { createSupportTicketEvent, deleteSupportTicket, updateSupportTicket, type DashboardUser, type SupportTicketDetail } from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getTicketStatusLabel } from "@/lib/labels";
import { eventoTicket, fechaHora } from "@/components/portal/etiquetas";
import { IncidentProject } from "@/components/tasks/incident-project";
import { LinkedTasks } from "@/components/tasks/linked-tasks";
import { AvisoGarantia, BadgeTipo, CambioEquipo } from "@/components/tickets/solicitud-cambio";
import { motivo, STATUSES } from "./datos";
import s from "./bandeja.module.css";

type Props = {
  ticket: SupportTicketDetail;
  onCambio: (ticket: SupportTicketDetail) => void;
  onGuardado: () => void;
  onEliminado: () => void;
  usuarios: DashboardUser[];
  permisos: { esAdmin: boolean; esSuperAdmin: boolean; veProyectos: boolean };
  expandirTareas: boolean;
  nombres: { cliente: (id: number) => string; usuario: (id?: number | null) => string; sistema: (id?: number | null) => string | null };
};

/**
 * El detalle de un ticket. Lo editado vive en la página: si falla el guardado, sigue ahí.
 */
export function DetalleTicket({ ticket, onCambio, onGuardado, onEliminado, usuarios, permisos, expandirTareas, nombres }: Props) {
  const [guardando, setGuardando] = useState(false);
  // D-29: lo que el cliente leerá. Si falla el envío, sigue en el campo.
  const [respuesta, setRespuesta] = useState("");
  const [respondiendo, setRespondiendo] = useState(false);
  const sistema = nombres.sistema(ticket.system_id);

  async function guardar() {
    if (guardando) return;
    setGuardando(true);
    try {
      const updated = await updateSupportTicket(ticket.id, { status: ticket.status, assigned_to: ticket.assigned_to, resolution: ticket.resolution });
      onCambio({ ...ticket, ...updated });
      onGuardado();
    } catch (err) {
      notifyError("No se pudo actualizar", motivo(err));
    } finally {
      setGuardando(false);
    }
  }

  async function agregarEvento() {
    try {
      const event = await createSupportTicketEvent(ticket.id, { event_type: "manual_note", notes: "Seguimiento manual" });
      onCambio({ ...ticket, events: [...ticket.events, event] });
    } catch (err) {
      notifyError("No se pudo agregar el evento", motivo(err));
    }
  }

  async function responder() {
    const texto = respuesta.trim();
    if (respondiendo || !texto) return;
    setRespondiendo(true);
    try {
      const event = await createSupportTicketEvent(ticket.id, { event_type: "team_reply", notes: texto });
      onCambio({ ...ticket, events: [...ticket.events, event] });
      setRespuesta("");
    } catch (err) {
      notifyError("No se envió la respuesta", motivo(err));
    } finally {
      setRespondiendo(false);
    }
  }

  async function eliminar() {
    const confirmed = await confirmDelete({ title: `¿Eliminar Ticket #${ticket.id}?`, text: "Esta acción no se puede deshacer." });
    if (!confirmed) return;
    try {
      await deleteSupportTicket(ticket.id);
      notifySuccess("Ticket eliminado");
      onEliminado();
    } catch (err) {
      notifyError("No se pudo eliminar", motivo(err));
    }
  }

  return (
    <div className="page-stack">
      <strong className="[overflow-wrap:anywhere]">{ticket.title}</strong>
      {permisos.esAdmin && permisos.veProyectos && ticket.kind === "incidencia" && (
        <IncidentProject key={ticket.id} ticketId={ticket.id} clientId={ticket.client_id} />
      )}
      <LinkedTasks kind="ticket" id={ticket.id} expanded={expandirTareas} />
      <div className={s.insignias}>
        <BadgeTipo kind={ticket.kind} />
        {sistema ? <span className="badge badge-draft">{sistema}</span> : null}
        <AvisoGarantia ticket={ticket} />
      </div>
      {ticket.description ? <p className={`doc-summary ${s.descripcion}`}>{ticket.description}</p> : null}
      {ticket.kind === "cambio" ? <CambioEquipo key={ticket.id} ticket={ticket} esAdmin={permisos.esAdmin} onActualizado={(t) => onCambio({ ...ticket, ...t })} /> : null}
      <div className="card-meta">
        <div><span className="card-label">Cliente</span><span>{nombres.cliente(ticket.client_id)}</span></div>
        <div><span className="card-label">Asignado</span><span>{nombres.usuario(ticket.assigned_to)}</span></div>
        <div><span className="card-label">Apertura</span><span>{fechaHora(ticket.opened_at)}</span></div>
        <div><span className="card-label">Resolución</span><span>{ticket.resolution || "-"}</span></div>
      </div>
      <div className="entity-form">
        <label>Estado
          <select value={ticket.status} onChange={(e) => onCambio({ ...ticket, status: e.target.value })}>
            {STATUSES.map((item) => <option key={item} value={item}>{getTicketStatusLabel(item)}</option>)}
          </select>
        </label>
        {permisos.esAdmin && (
          <label>Responsable
            <select value={ticket.assigned_to || ""} onChange={(e) => onCambio({ ...ticket, assigned_to: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Sin asignar</option>
              {usuarios.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </select>
          </label>
        )}
        <label>Resolución
          <textarea value={ticket.resolution || ""} rows={3} onChange={(e) => onCambio({ ...ticket, resolution: e.target.value })} />
        </label>
        <button className="button button-primary" type="button" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar cambios"}</button>
        <button className="button button-secondary" type="button" onClick={agregarEvento}>Agregar evento</button>
        {permisos.esSuperAdmin && <button className="button button-danger button-sm" type="button" onClick={eliminar}>Eliminar ticket</button>}
      </div>
      {ticket.status !== "closed" && (
        <div className="entity-form">
          <label>Responder al cliente
            <textarea aria-label="Responder al cliente" value={respuesta} rows={3} maxLength={2000} disabled={respondiendo}
              placeholder="El cliente lo leerá en su portal" onChange={(e) => setRespuesta(e.target.value)} />
          </label>
          <button className="button button-secondary" type="button" disabled={respondiendo || !respuesta.trim()} onClick={responder}>
            {respondiendo ? "Enviando…" : "Enviar al cliente"}
          </button>
        </div>
      )}
      <div className="table-like">
        <div className="table-row table-head"><span>Evento</span><span>Detalle</span><span>Fecha</span></div>
        {ticket.events.map((event) => (
          <div className="table-row" key={event.id}>
            <span>{eventoTicket(event.event_type)}</span>
            <span>{event.notes || `${event.from_status || ""} ${event.to_status || ""}`}</span>
            <span>{fechaHora(event.created_at)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
