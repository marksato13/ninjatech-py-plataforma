import { fechaHora } from "@/components/portal/etiquetas";

import type { Ficha } from "./ficha";
import { detalleEvento, textoEvento } from "./textos";

export function Historial({ ficha: { timeline } }: { ficha: Ficha }) {
  return (
    <>
      <h3>Historial</h3>
      {timeline.length === 0 ? (
        <div className="empty-state">No hay eventos registrados.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head"><span>Evento</span><span>Detalle</span><span>Fecha</span></div>
          {timeline.map((evento) => (
            <div className="table-row" key={evento.id}>
              <span>{textoEvento(evento.event_type)}</span>
              <span>{detalleEvento(evento)}</span>
              <span>{fechaHora(evento.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
