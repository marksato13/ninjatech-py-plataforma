"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { getWorkOrderRatingSummary, rateWorkOrder, type OrdenDetalle, type Valoracion } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { mensajeError } from "@/components/ninja-dev/etiquetas";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import s from "./ordenes.module.css";

const NOTAS = [1, 2, 3, 4, 5] as const;
export const MAX_COMENTARIO = 500;

const estrellas = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
// Con coma decimal, sin depender del idioma del navegador.
const promedio = (n: number) => n.toFixed(1).replace(".", ",");

function Nota({ v }: { v: Valoracion }) {
  return (
    <p className={s.texto}>
      <span aria-hidden="true">{estrellas(v.score)}</span> {v.score} de 5
      {v.comment ? <><br />«{v.comment}»</> : null}
    </p>
  );
}

/**
 * D-44 · el cliente valora la orden después de su conformidad. Es un favor: se puede omitir,
 * y si falla el envío lo elegido y lo escrito siguen ahí.
 */
export function ValorarOrden({ orden, onValorada }: { orden: OrdenDetalle; onValorada: (v: Valoracion) => void }) {
  const [nota, setNota] = useState(0);
  const [comentario, setComentario] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [omitida, setOmitida] = useState(false);

  if (orden.rating) {
    return (
      <div className={s.campo}>
        <span className="card-label">Tu valoración</span>
        <Nota v={orden.rating} />
      </div>
    );
  }
  if (omitida || !["accepted", "closed"].includes(orden.status)) return null;

  async function enviar(e: { preventDefault(): void }) {
    e.preventDefault();
    if (enviando || !nota) return;
    setEnviando(true);
    try {
      onValorada(await rateWorkOrder(orden.id, { score: nota, comment: comentario.trim() || null }));
    } catch (err) {
      notifyError("No se pudo guardar tu valoración", mensajeError(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className={s.campo} onSubmit={enviar}>
      <fieldset className={s.fila} disabled={enviando}>
        <legend className="card-label">¿Qué tal fue el trabajo? (opcional)</legend>
        {NOTAS.map((n) => (
          <label key={n} className={s.fila}>
            <input type="radio" name="nota" value={n} checked={nota === n} aria-label={`${n} de 5`}
              onChange={() => setNota(n)} />
            <span aria-hidden="true">{n}★</span>
          </label>
        ))}
      </fieldset>
      <label className={s.campo}>
        Comentario (opcional)
        <textarea aria-label="Comentario (opcional)" rows={2} maxLength={MAX_COMENTARIO} value={comentario}
          disabled={enviando} onChange={(e) => setComentario(e.target.value)} />
      </label>
      <div className={s.fila}>
        <button className="button button-primary button-sm" type="submit" disabled={enviando || !nota}>
          {enviando ? "Enviando…" : "Enviar valoración"}
        </button>
        <button className="button button-ghost button-sm" type="button" disabled={enviando} onClick={() => setOmitida(true)}>
          Ahora no
        </button>
      </div>
    </form>
  );
}

/** D-44 · Gestión: el promedio y los últimos comentarios. Sin valoraciones, no hay promedio. */
export function OpinionClientes() {
  const q = useQuery({ queryKey: QK.workOrderRatings(), queryFn: getWorkOrderRatingSummary, staleTime: 60_000 });
  return (
    <article className="panel" aria-labelledby="opinion-clientes">
      <h3 id="opinion-clientes">Opinión de los clientes</h3>
      {q.isPending ? <LoadingState>Cargando valoraciones…</LoadingState>
        : q.isError ? <ErrorState onRetry={() => void q.refetch()} retrying={q.isFetching}>No se pudieron cargar las valoraciones.</ErrorState>
          : q.data.count === 0 || q.data.average === null ? <p className="muted-small">Aún no hay valoraciones de clientes.</p>
            : (
              <div className={s.detalle}>
                <p className={s.texto}>
                  <strong className={s.numero}>{promedio(q.data.average)} de 5</strong>{" "}
                  en {q.data.count} {q.data.count === 1 ? "valoración" : "valoraciones"}
                </p>
                <ul className={s.historial}>
                  {q.data.recent.map((v) => (
                    <li key={v.work_order_id}>
                      <span className="muted-small">{v.work_order_number} · {v.client_name}</span>
                      <Nota v={v} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
    </article>
  );
}
