import { ArrowDown, ArrowUp, CheckCircle2, MessageSquareWarning, Pencil, Trash2 } from "lucide-react";
import type { CasoAceptacion } from "@/lib/api";
import { fecha } from "@/components/portal/etiquetas";
import { ESTADO, type Modo } from "./datos";
import s from "./uat.module.css";

export function CuerpoCaso({ caso, indice }: { caso: CasoAceptacion; indice: number }) {
  const e = ESTADO[caso.status];
  return (
    <>
      <div className={s.cabeceraCaso}>
        <strong className={s.tituloCaso}><span className={`muted-small ${s.numero}`}>{indice + 1}.</span>{caso.title}</strong>
        <span className={`badge ${e.clase}`}>
          {e.texto}
          {caso.decided_at && caso.status !== "pendiente" ? ` · ${fecha(caso.decided_at)}` : ""}
        </span>
      </div>
      <div className={s.bloque}>
        <span className="card-label">Pasos</span>
        <p className={`doc-summary ${s.texto}`}>{caso.steps}</p>
      </div>
      <div className={s.bloque}>
        <span className="card-label">Resultado esperado</span>
        <p className={`doc-summary ${s.texto}`}>{caso.expected}</p>
      </div>
      {caso.status === "observado" && caso.client_note ? (
        <div className={s.observacion}>
          <MessageSquareWarning size={14} className={s.iconoObservacion} aria-hidden="true" />
          <p className={`doc-summary ${s.texto}`}>«{caso.client_note}»</p>
        </div>
      ) : null}
    </>
  );
}

type AccionesProps = {
  caso: CasoAceptacion;
  modo: Modo;
  primero: boolean;
  ultimo: boolean;
  puedeQuitar: boolean;
  ocupado: boolean;
  on: { subir: () => void; bajar: () => void; editar: () => void; quitar: () => void };
};

/** Ordenar, editar y quitar un caso. Solo equipo. Un caso aprobado ya es evidencia del acta. */
export function AccionesEquipo({ caso: c, modo, primero, ultimo, puedeQuitar, ocupado, on }: AccionesProps) {
  return (
    <div className={`panel-actions ${s.acciones}`}>
      <button className="button button-ghost button-sm" type="button" aria-label={`Subir «${c.title}»`} disabled={primero || ocupado} onClick={on.subir}>
        <ArrowUp size={14} aria-hidden="true" />
      </button>
      <button className="button button-ghost button-sm" type="button" aria-label={`Bajar «${c.title}»`} disabled={ultimo || ocupado} onClick={on.bajar}>
        <ArrowDown size={14} aria-hidden="true" />
      </button>
      {c.status !== "aprobado" ? (
        <button className="button button-secondary button-sm" type="button" onClick={on.editar}>
          <Pencil size={14} aria-hidden="true" /> {c.status === "observado" ? "Corregir" : "Editar"}
        </button>
      ) : (
        <>
          {modo === "equipo" ? (
            <button className={`button button-secondary button-sm ${s.alto}`} type="button" aria-label={`Requisitos de «${c.title}»`} onClick={on.editar}>Requisitos</button>
          ) : null}
          <span className="muted-small">Aprobado: es evidencia del acta.</span>
        </>
      )}
      {puedeQuitar && c.status !== "aprobado" ? (
        <button className="button button-ghost button-sm" type="button" disabled={ocupado} onClick={on.quitar}>
          <Trash2 size={14} aria-hidden="true" /> Quitar
        </button>
      ) : null}
    </div>
  );
}

/** Aprobar u observar un caso. Solo el cliente que puede decidir. */
export function DecisionCliente({ ocupado, onAprobar, onObservar }: { ocupado: boolean; onAprobar: () => void; onObservar: () => void }) {
  return (
    <div className={`panel-actions ${s.acciones}`}>
      <button className="button button-success" type="button" disabled={ocupado} onClick={onAprobar}>
        <CheckCircle2 size={14} aria-hidden="true" /> Funciona
      </button>
      <button className="button button-secondary" type="button" disabled={ocupado} onClick={onObservar}>Observar</button>
    </div>
  );
}
