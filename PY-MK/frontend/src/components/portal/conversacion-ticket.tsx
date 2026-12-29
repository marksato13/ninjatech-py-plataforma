"use client";

import { useState } from "react";

import { getSupportTicket, sendTicketMessage, type SupportTicketDetail, type SupportTicketEventItem } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { detalleEvento, eventoTicket, fechaHora } from "@/components/portal/etiquetas";
import s from "./conversacion-ticket.module.css";

export const MAX_MENSAJE = 2000;

// Lo escrito y no enviado sobrevive a cerrar y reabrir el ticket: solo enviarlo lo vacía.
const borradores = new Map<number, string>();

/** En el orden en que pasó. El servidor ya quitó lo interno: aquí no se filtra nada más. */
export function ordenarConversacion(eventos: SupportTicketEventItem[]): SupportTicketEventItem[] {
  return [...eventos].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
}

function Entrada({ evento }: { evento: SupportTicketEventItem }) {
  if (evento.event_type === "client_message" || evento.event_type === "team_reply") {
    const propio = evento.event_type === "client_message";
    return (
      <li className={`${s.mensaje} ${propio ? s.cliente : s.equipo}`}>
        <span className={s.autor}>{propio ? "Tú" : "Equipo de soporte"} · {fechaHora(evento.created_at)}</span>
        <p className={s.texto}>{evento.notes}</p>
      </li>
    );
  }
  return (
    <li className={s.hito}>
      {eventoTicket(evento.event_type)}: {detalleEvento(evento.notes, evento.from_status, evento.to_status)} · {fechaHora(evento.created_at)}
    </li>
  );
}

type Props = {
  ticket: SupportTicketDetail;
  /** Recibe el ticket tal como queda tras responder: mensaje nuevo y, si esperaba respuesta, estado nuevo. */
  onActualizado: (ticket: SupportTicketDetail) => void;
};

/**
 * D-29 · la conversación de un ticket en el portal: los mensajes en orden y una respuesta.
 * Si falla el envío, lo escrito sigue en el campo.
 */
export function ConversacionTicket({ ticket, onActualizado }: Props) {
  const [texto, setTextoLocal] = useState(() => borradores.get(ticket.id) ?? "");
  const [enviando, setEnviando] = useState(false);
  const eventos = ordenarConversacion(ticket.events);
  const cerrado = ticket.status === "closed";
  const vacio = texto.trim() === "";

  function setTexto(valor: string) {
    borradores.set(ticket.id, valor);
    setTextoLocal(valor);
  }

  async function enviar(event: { preventDefault(): void }) {
    event.preventDefault();
    if (enviando || vacio) return;
    setEnviando(true);
    try {
      const mensaje = await sendTicketMessage(ticket.id, texto.trim());
      borradores.delete(ticket.id);
      setTextoLocal("");
      try {
        onActualizado(await getSupportTicket(ticket.id));
      } catch {
        // Ya se envió: aunque no se pueda releer el ticket, el mensaje se ve.
        onActualizado({ ...ticket, events: [...ticket.events, mensaje] });
      }
    } catch (err) {
      notifyError("No se envió tu respuesta", `${err instanceof Error ? err.message : ""} Lo que escribiste sigue en el campo.`.trim());
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className={s.conversacion}>
      <span className="card-label">Conversación</span>
      {eventos.length ? (
        <ol className={s.hilo}>
          {eventos.map((evento) => <Entrada key={evento.id} evento={evento} />)}
        </ol>
      ) : (
        <p className={s.cerrado}>Aún no hay mensajes en este ticket.</p>
      )}
      {cerrado ? (
        <p className={s.cerrado}>Este ticket está cerrado. Si el problema sigue, abre un ticket nuevo.</p>
      ) : (
        <form className="entity-form" onSubmit={enviar}>
          <label>
            Tu respuesta
            <textarea
              aria-label="Tu respuesta"
              rows={3}
              maxLength={MAX_MENSAJE}
              value={texto}
              disabled={enviando}
              onChange={(e) => setTexto(e.target.value)}
            />
          </label>
          <span className={s.contador}>{texto.length} / {MAX_MENSAJE}</span>
          <button className="button button-primary" type="submit" disabled={enviando || vacio}>
            {enviando ? "Enviando…" : "Enviar respuesta"}
          </button>
        </form>
      )}
    </div>
  );
}
