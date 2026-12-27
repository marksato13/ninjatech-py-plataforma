import type { Ref } from "react";
import { Pencil } from "lucide-react";

import type { ProjectTaskItem } from "@/lib/api";
import { assigneeLabel } from "@/lib/task-assignees";
import { AnotarHoras } from "@/components/horas/anotar-horas";
import { ETIQUETA_ESTADO, type EstadoTarea } from "./datos";
import { EvidenciaTarea } from "./evidencia";
import styles from "./mis-tareas.module.css";

export const COLUMNAS = "!grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_160px_minmax(0,2fr)]";

type Props = {
  tarea: ProjectTaskItem;
  /** Admin con permiso de escritura: puede editar la tarea. */
  editable: boolean;
  /** Puede cambiar el estado. */
  escribe: boolean;
  verEquipo: boolean;
  /** Fila elegida por enlace: recibe el foco. */
  filaRef?: Ref<HTMLDivElement>;
  bloqueada: boolean;
  onEditar: (tarea: ProjectTaskItem) => void;
  onMover: (tarea: ProjectTaskItem, estado: EstadoTarea) => void;
};

/**
 * Una tarea interna. El desplegable enseña siempre el estado que guarda la
 * caché, es decir, el último que confirmó el servidor: si el cambio falla, no
 * se queda con el que se pidió.
 */
export function TarjetaTarea({ tarea, editable, escribe, verEquipo, filaRef, bloqueada, onEditar, onMover }: Props) {
  return (
    <div
      className={`table-row items-center ${COLUMNAS} max-[900px]:!grid-cols-1`}
      ref={filaRef}
      tabIndex={filaRef ? -1 : undefined}
    >
      <span>
        <small className="block tabular-nums text-[var(--muted)]">Tarea #{tarea.id}</small>
        <strong className="font-semibold">{tarea.title}</strong>
        {editable && (
          <button type="button" className="button button-ghost button-sm mt-1 flex gap-1"
            aria-label={`Editar tarea ${tarea.id}, ${tarea.title}`} onClick={() => onEditar(tarea)}>
            <Pencil size={14} aria-hidden="true" /> Editar
          </button>
        )}
        {escribe && <AnotarHoras destino={{ task_id: tarea.id }} nombre={`la tarea ${tarea.id}, ${tarea.title}`} />}
      </span>
      <span className={styles.secundario}>{tarea.project_name}</span>
      <span className={styles.responsable}>
        {verEquipo ? assigneeLabel(tarea.assigned_user_id, tarea.assigned_user_name) : tarea.assigned_user_name}
      </span>
      <span>
        <select
          aria-label={`Estado de la tarea ${tarea.id}, ${tarea.title}`}
          value={tarea.status}
          disabled={!escribe || bloqueada}
          onChange={(e) => onMover(tarea, e.target.value as EstadoTarea)}
        >
          <option value="pending">{ETIQUETA_ESTADO.pending}</option>
          <option value="in_progress">{ETIQUETA_ESTADO.in_progress}</option>
          <option value="done">{ETIQUETA_ESTADO.done}</option>
        </select>
      </span>
      <span className={styles.secundario}>
        {tarea.description || (!tarea.evidence && "—")}
        {tarea.evidence && <EvidenciaTarea evidence={tarea.evidence} />}
      </span>
    </div>
  );
}
