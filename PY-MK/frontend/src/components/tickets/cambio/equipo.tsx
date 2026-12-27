"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitPullRequestArrow } from "lucide-react";

import { convertChange, estimateChange, getProjects, getUsers, type DashboardUser, type ProjectItem, type SupportTicketItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";

import { CabeceraCambio, DecisionDelCliente, Estimacion } from "./comunes";
import { accionesEquipo, HORAS_MAX, HORAS_MIN, horasValidas } from "./datos";
import styles from "./cambio.module.css";

type Props = {
  ticket: SupportTicketItem;
  esAdmin: boolean;
  onActualizado: (t: SupportTicketItem) => void;
};

/**
 * La estimación es dinero: lo escrito no se pierde si el envío falla, y no se envía
 * dos veces aunque se pulse Intro o el botón otra vez mientras sale la primera.
 */
function FormEstimacion({ ticket, alTerminar }: { ticket: SupportTicketItem; alTerminar: (t: SupportTicketItem) => void }) {
  const [horas, setHoras] = useState(ticket.estimate_hours != null ? String(ticket.estimate_hours) : "");
  const [nota, setNota] = useState(ticket.estimate_note ?? "");
  const enviando = useRef(false);
  const reestimar = ticket.estimate_hours != null;

  const estimar = useMutation({
    mutationFn: (v: { hours: number; note: string | null }) => estimateChange(ticket.id, v),
    onSuccess: (t) => {
      notifySuccess(ticket.client_decision === "rejected" ? "Estimación nueva enviada al cliente" : "Estimación enviada al cliente");
      alTerminar(t);
    },
    // Las horas y la nota siguen en el formulario para volver a enviarlas.
    onError: (err) => notifyError("No se pudo enviar la estimación. Lo escrito sigue aquí.", err instanceof Error ? err.message : undefined),
    onSettled: () => { enviando.current = false; },
  });

  const valor = horasValidas(horas);

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (valor === null || enviando.current || estimar.isPending) return;
    enviando.current = true;
    estimar.mutate({ hours: valor, note: nota.trim() || null });
  }

  return (
    <form className="entity-form" onSubmit={enviar}>
      <label className={styles.campo}>
        {reestimar ? "Reestimar (horas)" : "Horas estimadas"}
        <input
          type="number"
          inputMode="decimal"
          min={HORAS_MIN}
          max={HORAS_MAX}
          step={0.5}
          required
          value={horas}
          onChange={(e) => setHoras(e.target.value)}
          placeholder="Por ejemplo: 12"
        />
      </label>
      <label className={styles.campo}>
        Qué incluye la estimación (opcional, lo ve el cliente)
        <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={3} maxLength={1000} />
      </label>
      <div className="panel-actions">
        <button className="button button-primary" type="submit" disabled={valor === null || estimar.isPending}>
          {estimar.isPending ? "Enviando…" : reestimar ? "Enviar nueva estimación" : "Enviar estimación"}
        </button>
      </div>
      {ticket.client_decision === "rejected" ? <span className="muted-small">Al reestimar, el cliente vuelve a decidir.</span> : null}
    </form>
  );
}

function FormConversion({ ticket, alTerminar }: { ticket: SupportTicketItem; alTerminar: (t: SupportTicketItem) => void }) {
  const queryClient = useQueryClient();
  const [destino, setDestino] = useState<"existente" | "nuevo">("existente");
  const [proyectoId, setProyectoId] = useState("");
  const [proyectoNombre, setProyectoNombre] = useState("");
  const [responsable, setResponsable] = useState("");
  const enviando = useRef(false);

  const proyectos = useQuery<ProjectItem[]>({ queryKey: QK.projects(), queryFn: getProjects });
  const usuarios = useQuery<DashboardUser[]>({ queryKey: QK.users(), queryFn: () => getUsers() });
  const proyectosDelCliente = (proyectos.data ?? []).filter((p) => p.client_id === ticket.client_id);
  const equipo = (usuarios.data ?? []).filter((u) => u.is_active && u.role_code !== "client");

  const convertir = useMutation({
    mutationFn: () =>
      convertChange(ticket.id, {
        assigned_user_id: Number(responsable),
        project_id: destino === "existente" ? Number(proyectoId) : null,
        project_name: destino === "nuevo" ? proyectoNombre.trim() : null,
      }),
    onSuccess: (t) => {
      notifySuccess("Cambio convertido en tarea");
      alTerminar(t);
      void queryClient.invalidateQueries({ queryKey: QK.projects() });
    },
    onError: (err) => notifyError("No se pudo convertir", err instanceof Error ? err.message : undefined),
    onSettled: () => { enviando.current = false; },
  });

  const destinoValido = destino === "existente" ? !!proyectoId : proyectoNombre.trim().length >= 3;
  const listo = destinoValido && !!responsable;

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!listo || enviando.current || convertir.isPending) return;
    enviando.current = true;
    convertir.mutate();
  }

  const reintentar = (
    <button type="button" className="button button-secondary button-sm" onClick={() => { void proyectos.refetch(); void usuarios.refetch(); }}>
      Reintentar
    </button>
  );

  return (
    <form className="entity-form" onSubmit={enviar}>
      <span className="card-label">Convertir en tarea</span>
      <fieldset className={styles.destinos}>
        <legend className="sr-only">Dónde va la tarea</legend>
        <label className={styles.opcion}>
          <input type="radio" name={`destino-${ticket.id}`} checked={destino === "existente"} onChange={() => setDestino("existente")} />
          Proyecto existente
        </label>
        <label className={styles.opcion}>
          <input type="radio" name={`destino-${ticket.id}`} checked={destino === "nuevo"} onChange={() => setDestino("nuevo")} />
          Proyecto nuevo
        </label>
      </fieldset>
      {destino === "existente" ? (
        <label className={styles.campo}>
          Proyecto
          <select value={proyectoId} disabled={proyectos.isError} onChange={(e) => setProyectoId(e.target.value)}>
            <option value="">
              {proyectos.isLoading ? "Cargando proyectos…" : proyectos.isError ? "No se pudieron cargar los proyectos" : proyectosDelCliente.length ? "Elige un proyecto del cliente" : "El cliente no tiene proyectos"}
            </option>
            {proyectosDelCliente.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      ) : (
        <label className={styles.campo}>
          Nombre del proyecto nuevo (mínimo 3 caracteres)
          <input value={proyectoNombre} onChange={(e) => setProyectoNombre(e.target.value)} maxLength={160} />
        </label>
      )}
      <label className={styles.campo}>
        Responsable de la tarea
        <select value={responsable} disabled={usuarios.isError} onChange={(e) => setResponsable(e.target.value)}>
          <option value="">{usuarios.isLoading ? "Cargando el equipo…" : usuarios.isError ? "No se pudo cargar el equipo" : "Elige a una persona"}</option>
          {equipo.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
        </select>
      </label>
      {proyectos.isError || usuarios.isError ? (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <p className="form-error m-0">No se pudieron cargar los proyectos o el equipo.</p>
          {reintentar}
        </div>
      ) : null}
      <div className="panel-actions">
        <button className="button button-primary" type="submit" disabled={!listo || convertir.isPending}>
          <GitPullRequestArrow size={14} aria-hidden="true" /> {convertir.isPending ? "Convirtiendo…" : "Convertir en tarea"}
        </button>
      </div>
    </form>
  );
}

/** La caja del cambio en la bandeja del equipo: estimar y, si el cliente aprobó, convertir. */
export function CambioEquipo({ ticket, esAdmin, onActualizado }: Props) {
  const queryClient = useQueryClient();
  const { aprobado, convertido, puedeEstimar, puedeConvertir } = accionesEquipo(ticket, esAdmin);

  function alTerminar(t: SupportTicketItem) {
    onActualizado(t);
    void queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
  }

  return (
    <div className={styles.caja}>
      <CabeceraCambio titulo="Solicitud de cambio" ticket={ticket} />
      <Estimacion ticket={ticket} />
      <DecisionDelCliente ticket={ticket} />

      {puedeEstimar ? <FormEstimacion ticket={ticket} alTerminar={alTerminar} /> : null}
      {aprobado && !convertido && !esAdmin ? (
        <p className={`muted-small ${styles.texto}`}>Aprobado. Un administrador lo convertirá en tarea de un proyecto.</p>
      ) : null}
      {puedeConvertir ? <FormConversion ticket={ticket} alTerminar={alTerminar} /> : null}
      {convertido ? (
        <Link className={`button button-secondary ${styles.enlace}`} href={`/dashboard/projects/${ticket.converted_project_id}`}>
          Ver el proyecto
        </Link>
      ) : null}
    </div>
  );
}
