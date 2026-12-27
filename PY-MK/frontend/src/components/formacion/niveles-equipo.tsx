"use client";

import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { RequisitosNivel } from "@/components/formacion/requisitos-nivel";
import {
  corregirNivel,
  getNiveles,
  getProgresoEquipo,
  getTareasPorValidar,
  type Nivel,
  type Progreso,
  subirNivel,
  type TareaPorValidar,
  validarTarea,
} from "@/lib/api";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { clasificarFallo } from "@/components/ordenes/estado-detalle";
import { ErrorState } from "@/components/ui/query-state";

const mensaje = (e: unknown) => (e instanceof Error ? e.message : undefined);
const unir = (partes: string[]) => partes.length < 2 ? partes.join("") : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;

export function NivelesEquipo({ puedeCorregir }: { puedeCorregir: boolean }) {
  const equipo = useQuery({ queryKey: QK.progresoEquipo(), queryFn: getProgresoEquipo, retry: false });
  const tareas = useQuery({ queryKey: QK.tareasPorValidar(), queryFn: getTareasPorValidar, retry: false });
  const niveles = useQuery({ queryKey: QK.niveles(), queryFn: getNiveles, retry: false });
  const fallidas = [
    { consulta: tareas, que: "las tareas por validar" },
    { consulta: equipo, que: "el nivel del equipo" },
    { consulta: niveles, que: "los niveles" },
  ].filter(({ consulta }) => consulta.isError);

  if (fallidas.length) {
    // Reintentar repite solo lo que falló. Sin permiso o sin sesión no hay nada que repetir.
    const repetibles = fallidas.filter(({ consulta }) => clasificarFallo(consulta.error) === "conexion");
    return (
      <ErrorState
        onRetry={repetibles.length ? () => repetibles.forEach(({ consulta }) => void consulta.refetch()) : undefined}
        retrying={fallidas.some(({ consulta }) => consulta.isFetching)}
      >
        No se pudo cargar {unir(fallidas.map(({ que }) => que))}.
        {repetibles.length < fallidas.length ? " No tienes acceso o tu sesión terminó." : ""}
      </ErrorState>
    );
  }
  if (!equipo.data || !tareas.data || !niveles.data) return <div className="state-panel" role="status">Cargando…</div>;

  return (
    <div className="page-stack">
      <article className="panel">
        <div className="panel-head">
          <div><p className="eyebrow">Tareas</p><h3>Hechas, sin validar ({tareas.data.length})</h3></div>
        </div>
        {tareas.data.length === 0 ? <div className="empty-state">No hay tareas por validar.</div> : null}
        <div className="grid gap-4">
          {tareas.data.map((t) => <ValidarTarea key={t.task_id} tarea={t} />)}
        </div>
      </article>

      <article className="panel">
        <div className="panel-head"><div><p className="eyebrow">Equipo</p><h3>Nivel de cada carnalito</h3></div></div>
        {equipo.data.length === 0 ? <div className="empty-state">Todavía no hay carnalitos.</div> : null}
        <div className="grid gap-5">
          {equipo.data.map((p) => (
            <Persona key={p.user_id} p={p} niveles={niveles.data} puedeCorregir={puedeCorregir} />
          ))}
        </div>
      </article>
    </div>
  );
}

function useRefrescar() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: QK.progresoEquipo() });
    qc.invalidateQueries({ queryKey: QK.tareasPorValidar() });
  };
}

function ValidarTarea({ tarea }: { tarea: TareaPorValidar }) {
  const refrescar = useRefrescar();
  const [dificultad, setDificultad] = useState("1");
  const [calidad, setCalidad] = useState("2");
  const [nota, setNota] = useState("");
  const m = useMutation({
    mutationFn: () =>
      validarTarea(tarea.task_id, { difficulty: Number(dificultad), quality: Number(calidad), feedback: nota.trim() || null }),
    onSuccess: () => {
      refrescar();
      notifySuccess("Tarea validada", tarea.full_name);
    },
    onError: (e) => notifyError("No se pudo validar", mensaje(e)),
  });
  function enviar(e: FormEvent) {
    e.preventDefault();
    m.mutate();
  }
  return (
    <form className="entity-form" onSubmit={enviar} aria-label={`Validar ${tarea.title}`}>
      <div className="[overflow-wrap:anywhere]">
        <strong>{tarea.title}</strong>
        <div className="muted-small">{tarea.full_name}, {tarea.project_name}</div>
      </div>
      <label>
        Dificultad
        <select value={dificultad} onChange={(e) => setDificultad(e.target.value)}>
          <option value="1">Básica (10 puntos)</option>
          <option value="2">Intermedia (20 puntos)</option>
          <option value="3">Difícil (40 puntos)</option>
        </select>
      </label>
      <label>
        Calidad
        <select value={calidad} onChange={(e) => setCalidad(e.target.value)}>
          <option value="1">Cumple</option>
          <option value="2">Buena (+5)</option>
          <option value="3">Excelente (+10)</option>
        </select>
      </label>
      <label>
        Comentario para la persona
        <textarea value={nota} onChange={(e) => setNota(e.target.value)} minLength={3} maxLength={500} rows={2} />
      </label>
      <button className="button button-primary button-sm" type="submit" disabled={m.isPending}>
        {m.isPending ? "Validando…" : "Validar tarea"}
      </button>
    </form>
  );
}

function Persona({ p, niveles, puedeCorregir }: { p: Progreso; niveles: Nivel[]; puedeCorregir: boolean }) {
  const refrescar = useRefrescar();
  const [nivel, setNivel] = useState(String(p.level.numero));
  const [motivo, setMotivo] = useState("");
  const subir = useMutation({
    mutationFn: () => subirNivel(p.user_id),
    onSuccess: (n) => {
      refrescar();
      setNivel(String(n.level.numero));
      notifySuccess(`Ahora es ${n.level.nombre}`, p.full_name);
    },
    onError: (e) => notifyError("No se pudo subir de nivel", mensaje(e)),
  });
  const corregir = useMutation({
    mutationFn: () => corregirNivel(p.user_id, Number(nivel), motivo.trim()),
    onSuccess: () => {
      refrescar();
      setMotivo("");
      notifySuccess("Nivel corregido", p.full_name);
    },
    onError: (e) => notifyError("No se pudo corregir", mensaje(e)),
  });

  async function ascender() {
    const ok = await confirmAction({
      title: `Subir a ${p.next_level?.nombre}`,
      text: `${p.full_name} pasará de ${p.level.nombre} a ${p.next_level?.nombre}.`,
      confirmText: "Subir de nivel",
    });
    if (ok) subir.mutate();
  }
  function enviar(e: FormEvent) {
    e.preventDefault();
    corregir.mutate();
  }

  return (
    <section aria-label={p.full_name} className="grid gap-2 border-b border-[color:var(--line)] pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="[overflow-wrap:anywhere]">
          <strong>{p.full_name}</strong>{" "}
          <span className="muted-small">
            Nivel {p.level.numero}, {p.level.nombre}. {p.points} puntos{p.is_active ? "" : ", desactivado"}
          </span>
        </div>
        {p.can_promote ? (
          <button className="button button-primary button-sm" type="button" disabled={subir.isPending} onClick={ascender}>
            Subir a {p.next_level?.nombre}
          </button>
        ) : null}
      </div>
      <RequisitosNivel progreso={p} de={p.full_name} />
      {puedeCorregir ? (
        <details>
          <summary className="min-h-[32px] cursor-pointer py-1">
            Corregir nivel<span className="sr-only"> de {p.full_name}</span>
          </summary>
          <form className="entity-form" onSubmit={enviar}>
            <label>
              Nivel
              <select value={nivel} onChange={(e) => setNivel(e.target.value)}>
                {niveles.map((n) => <option key={n.numero} value={n.numero}>{n.numero}. {n.nombre}</option>)}
              </select>
            </label>
            <label>
              Motivo, la persona lo verá
              <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required minLength={3} maxLength={500} />
            </label>
            <button className="button button-ghost button-sm" type="submit" disabled={corregir.isPending || nivel === String(p.level.numero)}>
              {corregir.isPending ? "Guardando…" : "Guardar corrección"}
            </button>
          </form>
        </details>
      ) : null}
    </section>
  );
}
