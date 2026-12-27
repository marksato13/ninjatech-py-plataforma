import type { Ref } from "react";
import { ListChecks } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { updateMyTaskStatus, type ProjectTaskItem } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { COLUMNAS, TarjetaTarea } from "./tarjeta";
import type { EstadoTarea } from "./datos";

type Props = {
  tareas: ProjectTaskItem[];
  consulta: { cargando: boolean; error: unknown; recargando: boolean; reintentar: () => void };
  /** Texto cuando no hay tareas; `null` si no se debe mostrar la lista, como con una tarea elegida que ya no está. */
  vacio: string | null;
  admin: boolean;
  escribe: boolean;
  verEquipo: boolean;
  seleccion: { id: number | null; ref: Ref<HTMLDivElement> };
  onEditar: (tarea: ProjectTaskItem) => void;
};

/** La tarea cambió o desapareció en el servidor: lo que hay en pantalla ya no es su estado real. */
function quedoDesfasada(error: unknown) {
  return error instanceof ApiError && (error.status === 404 || error.status === 409);
}

/** Tareas internas asignadas, con su cambio de estado. */
export function ListaTareas({ tareas, consulta, vacio, admin, escribe, verEquipo, seleccion, onEditar }: Props) {
  const qc = useQueryClient();
  const mover = useMutation({
    mutationFn: ({ id, status }: { id: number; status: EstadoTarea }) => updateMyTaskStatus(id, status),
    onSuccess: async (task) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: QK.myTasks() }),
        qc.invalidateQueries({ queryKey: QK.tracking(task.project_id) }),
        qc.invalidateQueries({ queryKey: QK.portalProjectTasks(task.project_id) }),
      ]);
    },
    onError: async (e: unknown) => {
      notifyError("No se pudo cambiar el estado", e instanceof Error ? e.message : undefined);
      // Un corte deja la tarea como estaba, que es lo último confirmado. Un 404 o
      // un 409 dicen que eso ya no es cierto: se vuelve a pedir su estado real.
      if (quedoDesfasada(e)) await qc.invalidateQueries({ queryKey: QK.myTasks() });
    },
  });

  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Asignaciones</p>
          <h3>Tareas de tus proyectos</h3>
        </div>
      </div>

      {Boolean(consulta.error) && (
        <ErrorState onRetry={consulta.reintentar} retrying={consulta.recargando}>No se pudieron cargar las tareas.</ErrorState>
      )}

      {consulta.cargando ? (
        <LoadingState>Cargando tareas…</LoadingState>
      ) : consulta.error || vacio === null ? null : tareas.length === 0 ? (
        <EmptyState icon={ListChecks} title={vacio} />
      ) : (
        <div className="table-like">
          <div className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}>
            <span>Tarea</span>
            <span>Proyecto</span>
            <span>Responsable</span>
            <span>Estado</span>
            <span>Descripción</span>
          </div>
          {tareas.map((tarea) => (
            <TarjetaTarea
              key={tarea.id}
              tarea={tarea}
              editable={admin && escribe}
              escribe={escribe}
              verEquipo={verEquipo}
              filaRef={seleccion.id === tarea.id ? seleccion.ref : undefined}
              bloqueada={mover.isPending}
              onEditar={onEditar}
              onMover={(t, status) => mover.mutate({ id: t.id, status })}
            />
          ))}
        </div>
      )}
    </article>
  );
}
