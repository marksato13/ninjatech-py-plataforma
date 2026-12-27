"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { GitPullRequestArrow } from "lucide-react";

import { convertChange, getProjects, getUsers, type DashboardUser, type ProjectItem, type SupportTicketItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import s from "./cambio.module.css";

/** Solo un admin, con el cambio aprobado: lo convierte en tarea de un proyecto existente o nuevo. */
export function FormConvertir({ ticket, onHecho }: { ticket: SupportTicketItem; onHecho: (t: SupportTicketItem) => void }) {
  const [destino, setDestino] = useState<"existente" | "nuevo">("existente");
  const [proyectoId, setProyectoId] = useState("");
  const [proyectoNombre, setProyectoNombre] = useState("");
  const [responsable, setResponsable] = useState("");

  const { data: proyectos = [] } = useQuery<ProjectItem[]>({ queryKey: QK.projects(), queryFn: getProjects });
  const { data: usuarios = [] } = useQuery<DashboardUser[]>({ queryKey: QK.users(), queryFn: () => getUsers() });
  const proyectosDelCliente = proyectos.filter((p) => p.client_id === ticket.client_id);
  const equipo = usuarios.filter((u) => u.is_active && u.role_code !== "client");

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

  const destinoValido = destino === "existente" ? !!proyectoId : proyectoNombre.trim().length >= 3;

  return (
    <form
      className="entity-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (destinoValido && responsable) convertir.mutate();
      }}
    >
      <span className="card-label">Convertir en tarea</span>
      <div className={`row-center ${s.destinos}`}>
        <label className={`row-center ${s.opcion}`}>
          <input type="radio" name={`destino-${ticket.id}`} checked={destino === "existente"} onChange={() => setDestino("existente")} />
          Proyecto existente
        </label>
        <label className={`row-center ${s.opcion}`}>
          <input type="radio" name={`destino-${ticket.id}`} checked={destino === "nuevo"} onChange={() => setDestino("nuevo")} />
          Proyecto nuevo
        </label>
      </div>
      {destino === "existente" ? (
        <select aria-label="Proyecto" value={proyectoId} onChange={(e) => setProyectoId(e.target.value)}>
          <option value="">{proyectosDelCliente.length ? "Elige un proyecto del cliente" : "El cliente no tiene proyectos"}</option>
          {proyectosDelCliente.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      ) : (
        <input
          value={proyectoNombre}
          onChange={(e) => setProyectoNombre(e.target.value)}
          maxLength={160}
          placeholder="Nombre del proyecto nuevo (mínimo 3 caracteres)"
        />
      )}
      <select aria-label="Responsable" value={responsable} onChange={(e) => setResponsable(e.target.value)}>
        <option value="">Responsable de la tarea</option>
        {equipo.map((u) => (
          <option key={u.id} value={u.id}>{u.full_name}</option>
        ))}
      </select>
      <div className="panel-actions">
        <button className="button button-primary" type="submit" disabled={!destinoValido || !responsable || convertir.isPending}>
          <GitPullRequestArrow size={14} aria-hidden="true" /> {convertir.isPending ? "Convirtiendo…" : "Convertir en tarea"}
        </button>
      </div>
    </form>
  );
}
