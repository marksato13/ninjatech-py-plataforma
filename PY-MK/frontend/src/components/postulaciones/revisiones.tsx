import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { fechaHora } from "@/components/portal/etiquetas";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { createJobApplicationReview } from "@/lib/api";

import type { PropsPieza } from "./ficha";
import { RECOMENDACIONES, textoPersona, textoRecomendacion } from "./textos";

export function Revisiones({ ficha: { application, reviews }, refrescar }: PropsPieza) {
  const [puntaje, setPuntaje] = useState("3");
  const [recomendacion, setRecomendacion] = useState("approve");
  const [notas, setNotas] = useState("");

  const registrar = useMutation({
    mutationFn: () => createJobApplicationReview(application.id, {
      score: Number(puntaje), recommendation: recomendacion, notes: notas.trim() || null,
    }),
    onSuccess: async () => {
      setNotas("");
      await refrescar();
      notifySuccess("Revisión registrada", "Quedó en el historial.");
    },
    onError: (error) => void notifyError("No se pudo registrar", error.message),
  });

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!registrar.isPending) registrar.mutate();
  }

  return (
    <>
      <h3>Agregar revisión</h3>
      <form className="entity-form" onSubmit={guardar}>
        <label className="form-field">
          Puntuación (de 1 a 5)
          <select className="input" value={puntaje} onChange={(event) => setPuntaje(event.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="form-field">
          Recomendación
          <select className="input" value={recomendacion} onChange={(event) => setRecomendacion(event.target.value)}>
            {RECOMENDACIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="form-field">
          Comentario (opcional)
          <textarea className="input" rows={4} maxLength={1000} readOnly={registrar.isPending} value={notas}
            onChange={(event) => setNotas(event.target.value)} />
        </label>
        <button className="button button-primary" type="submit" disabled={registrar.isPending}>
          {registrar.isPending ? "Guardando…" : "Registrar revisión"}
        </button>
      </form>

      <h3 className="panel-head-spaced">Revisiones registradas</h3>
      {reviews.length === 0 ? (
        <div className="empty-state">No hay revisiones registradas.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head"><span>Revisor</span><span>Detalle</span><span>Fecha</span></div>
          {reviews.map((r) => (
            <div className="table-row" key={r.id}>
              <span>{textoPersona(r.reviewer_name, r.reviewer_user_id)}</span>
              <div>
                <strong>{r.score}/5, {textoRecomendacion(r.recommendation)}</strong>
                <span className="card-subtitle whitespace-pre-wrap">{r.notes || "Sin comentario"}</span>
              </div>
              <span>{fechaHora(r.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
