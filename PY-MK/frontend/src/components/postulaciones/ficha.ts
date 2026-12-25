import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  getJobApplication,
  getJobApplicationAssignments,
  getJobApplicationAttachments,
  getJobApplicationNotes,
  getJobApplicationReviews,
  getJobApplicationTimeline,
} from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

async function cargarFicha(id: number) {
  const [application, timeline, assignments, reviews, notes, attachments] = await Promise.all([
    getJobApplication(id),
    getJobApplicationTimeline(id),
    getJobApplicationAssignments(id),
    getJobApplicationReviews(id),
    getJobApplicationNotes(id),
    getJobApplicationAttachments(id),
  ]);
  return { application, timeline, assignments, reviews, notes, attachments };
}

export type Ficha = Awaited<ReturnType<typeof cargarFicha>>;

export type PropsPieza = {
  ficha: Ficha;
  /** Tras guardar. No falla: si la recarga se corta, la página avisa y conserva lo que había. */
  refrescar: () => Promise<unknown>;
};

export function useFicha(id: number) {
  const cache = useQueryClient();
  const consulta = useQuery({
    queryKey: QK.jobApplication(id),
    queryFn: () => cargarFicha(id),
    retry: false,
    enabled: Number.isInteger(id) && id > 0,
  });

  function refrescar() {
    // El listado muestra el estado y el puntaje. Su clave lleva filtros; la de la ficha, un número.
    void cache.invalidateQueries({
      queryKey: [QK.jobApplications()[0]],
      predicate: ({ queryKey }) => typeof queryKey[1] !== "number",
    });
    return consulta.refetch();
  }

  const { error } = consulta;
  const sinAcceso = error instanceof ApiError && [401, 403, 404].includes(error.status);
  return { consulta, ficha: sinAcceso ? undefined : consulta.data, refrescar };
}
