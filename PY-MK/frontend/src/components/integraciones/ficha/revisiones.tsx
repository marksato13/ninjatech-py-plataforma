import Link from "next/link";

import type { DashboardUser, SecurityReviewItem } from "@/lib/api";
import { fechaCorta } from "@/lib/consolas";
import { getReviewStatusLabel } from "@/lib/labels";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { LoadingState } from "@/components/ui/query-state";

import { BloqueCaido } from "./bloque-caido";
import type { Consulta } from "./consulta";
import { nombreUsuario, plural } from "./datos";
import { COLUMNAS } from "./equipos";
import styles from "./ficha.module.css";

type Props = { revisiones: Consulta<SecurityReviewItem[]>; usuarios: DashboardUser[] };

export function RevisionesConsola({ revisiones, usuarios }: Props) {
  const lista = revisiones.data ?? [];
  const listo = !revisiones.isLoading && !revisiones.isError;
  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Seguridad</p><h3>Revisiones</h3></div>
        {listo ? <span className={styles.nota}>{plural(lista.length, "revisión", "revisiones")}</span> : null}
      </div>
      {revisiones.isLoading ? (
        <LoadingState>Cargando revisiones…</LoadingState>
      ) : revisiones.isError ? (
        <BloqueCaido que="las revisiones" error={revisiones.error} onRetry={() => void revisiones.refetch()} retrying={revisiones.isFetching} />
      ) : lista.length === 0 ? (
        <div className="empty-state">No hay revisiones asociadas.</div>
      ) : (
        <div className="table-like">
          <div className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}><span>Revisión</span><span>Estado</span><span>Revisor</span><span>Programada</span><span>Acción</span></div>
          {lista.map((revision) => (
            <div className={`table-row items-center ${COLUMNAS} max-[900px]:!grid-cols-1`} key={revision.id}>
              <span>#{revision.id}</span>
              <span><span className={`badge ${getStatusBadgeClass(revision.status)}`}>{getReviewStatusLabel(revision.status)}</span></span>
              <span>{nombreUsuario(usuarios, revision.reviewer_user_id)}</span>
              <span>{fechaCorta(revision.scheduled_at)}</span>
              <span><Link className="button button-ghost button-sm" aria-label={`Ver revisión ${revision.id}`} href={`/dashboard/security-reviews/${revision.id}`}>Ver</Link></span>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
