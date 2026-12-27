"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock } from "lucide-react";

import { diaDeLima } from "@/components/ordenes/etiquetas";
import { diaSinHora } from "@/components/portal/etiquetas";
import { mensajeError } from "@/components/ninja-dev/etiquetas";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { Modal } from "@/components/ui/modal";
import {
  createTimeEntry, deleteTimeEntry, getMyTimeEntries, updateTimeEntry, type HorasDestino, type HorasItem,
} from "@/lib/api";
import { confirmDelete, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";

import { aCampo, aMinutos, MAX_NOTA, textoHoras } from "./datos";
import s from "./horas.module.css";

type Form = { horas: string; dia: string; nota: string };

const vacio = (): Form => ({ horas: "", dia: diaDeLima(), nota: "" });

/**
 * D-43: anotar horas en una tarea u orden propia en pocos segundos. El día de
 * hoy viene puesto y el foco va a las horas: escribir «1,5» y pulsar Intro basta.
 * Debajo, lo que la persona ya anotó ahí, para corregirlo o quitarlo.
 */
export function AnotarHoras({ destino, nombre }: { destino: HorasDestino; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" className="button button-ghost button-sm flex gap-1" aria-label={`Anotar horas en ${nombre}`}
        onClick={() => setAbierto(true)}>
        <Clock size={14} aria-hidden="true" /> Horas
      </button>
      <Modal isOpen={abierto} size="simple" title={`Horas en ${nombre}`} onClose={() => setAbierto(false)}>
        <PanelHoras destino={destino} />
      </Modal>
    </>
  );
}

export function PanelHoras({ destino }: { destino: HorasDestino }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(vacio);
  const [editando, setEditando] = useState<HorasItem | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const hoy = diaDeLima();
  const minutos = aMinutos(form.horas);

  const mias = useQuery({ queryKey: QK.timeEntries(destino), queryFn: () => getMyTimeEntries(destino) });
  const invalidar = () => qc.invalidateQueries({ queryKey: QK.timeEntriesAll() });

  const guardar = useMutation({
    mutationFn: () => {
      const datos = { work_date: form.dia, minutes: minutos ?? 0, note: form.nota.trim() || null };
      return editando ? updateTimeEntry(editando.id, datos) : createTimeEntry(destino, datos);
    },
    onSuccess: () => {
      notifySuccess(editando ? "Horas corregidas" : "Horas anotadas");
      setEditando(null);
      setForm(f => ({ ...vacio(), dia: f.dia }));
      setAviso(null);
    },
    // Lo escrito se queda: solo se explica qué falló.
    onError: (e: unknown) => setAviso(mensajeError(e) ?? "No se pudieron guardar las horas. Inténtalo de nuevo."),
    onSettled: invalidar,
  });

  const quitar = useMutation({
    mutationFn: (h: HorasItem) => deleteTimeEntry(h.id),
    onSuccess: () => notifySuccess("Horas quitadas"),
    onError: (e: unknown) => setAviso(mensajeError(e) ?? "No se pudieron quitar las horas."),
    onSettled: invalidar,
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (minutos === null) {
      setAviso("Escribe las horas, por ejemplo 1,5 o 1:30. Entre 1 minuto y 24 h.");
      return;
    }
    if (!form.dia || form.dia > hoy) {
      setAviso("Elige un día de hoy o anterior.");
      return;
    }
    guardar.mutate();
  }

  function corregir(h: HorasItem) {
    setEditando(h);
    setAviso(null);
    setForm({ horas: aCampo(h.minutes), dia: h.work_date, nota: h.note ?? "" });
  }

  async function pedirQuitar(h: HorasItem) {
    const ok = await confirmDelete({
      title: "¿Quitar estas horas?",
      text: `Se quitan ${textoHoras(h.minutes)} del ${diaSinHora(h.work_date)}. Queda constancia en la auditoría.`,
      confirmText: "Quitar horas",
    });
    if (ok) quitar.mutate(h);
  }

  const ocupado = guardar.isPending || quitar.isPending;
  return (
    <div className={s.panel}>
      <form className={s.form} onSubmit={enviar} noValidate>
        <label className={s.campo}>
          <span>Horas</span>
          <input inputMode="decimal" autoFocus value={form.horas} placeholder="1,5" aria-describedby="horas-ayuda"
            aria-invalid={aviso !== null && minutos === null}
            onChange={e => setForm({ ...form, horas: e.target.value })} disabled={guardar.isPending} />
          <small id="horas-ayuda">Con coma o con dos puntos: 1,5 o 1:30.</small>
        </label>
        <label className={s.campo}>
          <span>Día</span>
          <input type="date" value={form.dia} max={hoy} onChange={e => setForm({ ...form, dia: e.target.value })}
            disabled={guardar.isPending} />
        </label>
        <label className={`${s.campo} ${s.ancho}`}>
          <span>Nota (opcional)</span>
          <input value={form.nota} maxLength={MAX_NOTA} onChange={e => setForm({ ...form, nota: e.target.value })}
            disabled={guardar.isPending} />
        </label>
        {aviso && <p className={`${s.ancho} ${s.error}`} role="alert">{aviso}</p>}
        <div className={`${s.ancho} ${s.acciones}`}>
          {editando && (
            <button type="button" className="button button-ghost" disabled={guardar.isPending}
              onClick={() => { setEditando(null); setForm(vacio()); setAviso(null); }}>Cancelar corrección</button>
          )}
          <button type="submit" className="button button-primary" disabled={ocupado}>
            {guardar.isPending ? "Guardando…" : editando ? "Guardar corrección" : "Guardar horas"}
          </button>
        </div>
      </form>

      <section aria-labelledby="mis-horas">
        <h4 id="mis-horas" className={s.subtitulo}>Lo que anotaste aquí</h4>
        {mias.isPending ? <LoadingState>Cargando tus horas…</LoadingState>
          : mias.isError ? (
            <ErrorState onRetry={() => void mias.refetch()} retrying={mias.isFetching}>
              No se pudieron cargar tus horas: {mensajeError(mias.error)}
            </ErrorState>
          ) : mias.data.length === 0 ? <p className="muted-small">Todavía no anotaste horas aquí.</p>
          : (
            <>
              <p className="muted-small">Total: <strong>{textoHoras(mias.data.reduce((t, h) => t + h.minutes, 0))}</strong></p>
              <ul className={s.lista}>
                {mias.data.map(h => (
                  <li key={h.id} className={editando?.id === h.id ? s.elegida : undefined}>
                    <span>
                      <strong>{textoHoras(h.minutes)}</strong> el {diaSinHora(h.work_date)}
                      {h.note && <small>{h.note}</small>}
                    </span>
                    <span className={s.botones}>
                      <button type="button" className="button button-ghost button-sm" disabled={ocupado}
                        aria-label={`Corregir horas del ${diaSinHora(h.work_date)}`} onClick={() => corregir(h)}>Corregir</button>
                      <button type="button" className="button button-ghost button-sm" disabled={ocupado}
                        aria-label={`Quitar horas del ${diaSinHora(h.work_date)}`} onClick={() => void pedirQuitar(h)}>Quitar</button>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
      </section>
    </div>
  );
}
