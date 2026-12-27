"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { GitPullRequestArrow } from "lucide-react";

import { convertChange, getProjects, getUsers, type DashboardUser, type ProjectItem, type SupportTicketItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { ErrorState } from "@/components/ui/query-state";
import { NOMBRE_PROYECTO_MAX, NOMBRE_PROYECTO_MIN } from "./datos";
import s from "./cambio.module.css";

/**
 * Solo un admin, con el cambio aprobado: lo convierte en tarea de un proyecto existente o nuevo.
 * Si falla, lo elegido se conserva. Si no cargan los proyectos o el equipo, se dice y se puede
 * reintentar: no se confunde con un cliente sin proyectos.
 */
export function FormConvertir({ ticket, onHecho }: { ticket: SupportTicketItem; onHecho: (t: SupportTicketItem) => void }) {
  const [destino, setDestino] = useState<"existente" | "nuevo">("existente");
  const [proyectoId, setProyectoId] = useState("");
  const [proyectoNombre, setProyectoNombre] = useState("");
  const [responsable, setResponsable] = useState("");

  const proyectosQ = useQuery<ProjectItem[]>({ queryKey: QK.projects(), queryFn: getProjects });
  const usuariosQ = useQuery<DashboardUser[]>({ queryKey: QK.users(), queryFn: () => getUsers() });
  const proyectosDelCliente = (proyectosQ.data ?? []).filter((p) => p.client_id === ticket.client_id);
  const equipo = (usuariosQ.data ?? []).filter((u) => u.is_active && u.role_code !== "client");

  const convertir = useMutation({
    mutationFn: () =>
      convertChange(ticket.id, {
        assigned_user_id: Number(responsable),
        project_id: destino === "existente" ? Number(proyectoId) : null,
        project_name: destino === "nuevo" ? proyectoNombre.trim() : null,
      }),
    onSuccess: (t) => {
      notifySuccess("Cambio convertido en tarea");
      onHecho(t);
    },
    onError: (err) => notifyError("No se pudo convertir", err instanceof Error ? err.message : undefined),
  });

  const nombreCorto = proyectoNombre.trim().length > 0 && proyectoNombre.trim().length < NOMBRE_PROYECTO_MIN;
  const destinoValido = destino === "existente" ? !!proyectoId : proyectoNombre.trim().length >= NOMBRE_PROYECTO_MIN;
  const listo = destinoValido && !!responsable;
  const id = `convertir-${ticket.id}`;

  return (
    <form
      className="entity-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (listo && !convertir.isPending) convertir.mutate();
      }}
    >
      <fieldset className={s.grupo}>
        <legend className="card-label">Convertir en tarea de</legend>
        <div className={`row-center ${s.destinos}`}>
          <label className={`row-center ${s.opcion}`}>
            <input type="radio" name={`${id}-destino`} checked={destino === "existente"} onChange={() => setDestino("existente")} />
            Proyecto existente
          </label>
          <label className={`row-center ${s.opcion}`}>
            <input type="radio" name={`${id}-destino`} checked={destino === "nuevo"} onChange={() => setDestino("nuevo")} />
            Proyecto nuevo
          </label>
        </div>
      </fieldset>

      {destino === "nuevo" ? (
        <div>
          <label className="form-field">
            Nombre del proyecto nuevo
            <input
              value={proyectoNombre}
              onChange={(e) => setProyectoNombre(e.target.value)}
              maxLength={NOMBRE_PROYECTO_MAX}
              aria-invalid={nombreCorto || undefined}
              aria-describedby={nombreCorto ? `${id}-nombre` : undefined}
            />
          </label>
          {nombreCorto ? (
            <p className={`form-error ${s.aviso}`} id={`${id}-nombre`}>El nombre necesita al menos {NOMBRE_PROYECTO_MIN} caracteres.</p>
          ) : null}
        </div>
      ) : proyectosQ.isError ? (
        <ErrorState onRetry={() => proyectosQ.refetch()} retrying={proyectosQ.isFetching}>
          No se pudieron cargar los proyectos del cliente.
        </ErrorState>
      ) : (
        <label className="form-field">
          Proyecto
          <select value={proyectoId} onChange={(e) => setProyectoId(e.target.value)} disabled={proyectosQ.isLoading}>
            <option value="">
              {proyectosQ.isLoading ? "Cargando proyectos…" : proyectosDelCliente.length ? "Elige un proyecto del cliente" : "El cliente no tiene proyectos"}
            </option>
            {proyectosDelCliente.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      )}

      {usuariosQ.isError ? (
        <ErrorState onRetry={() => usuariosQ.refetch()} retrying={usuariosQ.isFetching}>
          No se pudo cargar el equipo para elegir responsable.
        </ErrorState>
      ) : (
        <label className="form-field">
          Responsable de la tarea
          <select value={responsable} onChange={(e) => setResponsable(e.target.value)} disabled={usuariosQ.isLoading}>
            <option value="">{usuariosQ.isLoading ? "Cargando equipo…" : "Elige quién la hará"}</option>
            {equipo.map((u) => (
              <option key={u.id} value={u.id}>{u.full_name}</option>
            ))}
          </select>
        </label>
      )}

      <div className="panel-actions">
        <button className="button button-primary" type="submit" disabled={!listo || convertir.isPending}>
          <GitPullRequestArrow size={14} aria-hidden="true" /> {convertir.isPending ? "Convirtiendo…" : "Convertir en tarea"}
        </button>
      </div>
    </form>
  );
}
