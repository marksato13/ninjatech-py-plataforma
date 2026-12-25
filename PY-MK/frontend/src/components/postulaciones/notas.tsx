import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { fechaHora } from "@/components/portal/etiquetas";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { createJobApplicationNote } from "@/lib/api";

import type { PropsPieza } from "./ficha";
import { textoPersona } from "./textos";

export function Notas({ ficha: { application, notes }, refrescar }: PropsPieza) {
  const [texto, setTexto] = useState("");
  const valida = texto.trim().length >= 3;

  const agregar = useMutation({
    mutationFn: () => createJobApplicationNote(application.id, { note: texto.trim(), visibility: "internal" }),
    onSuccess: async () => {
      setTexto("");
      await refrescar();
      notifySuccess("Nota agregada", "Quedó en el historial.");
    },
    onError: (error) => void notifyError("No se pudo agregar", error.message),
  });

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valida && !agregar.isPending) agregar.mutate();
  }

  return (
    <>
      <h3>Agregar nota interna</h3>
      <form className="entity-form" onSubmit={guardar}>
        <label className="form-field">
          Nota
          <textarea className="input" rows={4} minLength={3} maxLength={2000} readOnly={agregar.isPending} value={texto}
            onChange={(event) => setTexto(event.target.value)} />
        </label>
        <button className="button button-primary" type="submit" disabled={!valida || agregar.isPending}>
          {agregar.isPending ? "Guardando…" : "Agregar nota"}
        </button>
      </form>
      <p className="form-status">La ven administración y los revisores asignados. El postulante no.</p>

      <h3 className="panel-head-spaced">Notas registradas</h3>
      {notes.length === 0 ? (
        <div className="empty-state">No hay notas registradas.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head"><span>Autor</span><span>Nota</span><span>Fecha</span></div>
          {notes.map((n) => (
            <div className="table-row" key={n.id}>
              <span>{textoPersona(n.author_name, n.author_user_id)}</span>
              <span className="whitespace-pre-wrap">{n.note}</span>
              <span>{fechaHora(n.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
