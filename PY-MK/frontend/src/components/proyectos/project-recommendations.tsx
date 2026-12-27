"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Medal, UserRound } from "lucide-react";

import { getProjectRecommendations } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { AvisoBloque } from "@/components/proyectos/aviso-bloque";

function matchCount(reason?: string | null) {
  try {
    return (JSON.parse(reason || "{}") as { matches?: unknown[] } | null)?.matches?.length ?? 0;
  } catch {
    return 0;
  }
}

/** Personas cuyas habilidades aprobadas coinciden con las que pide el proyecto. */
export function ProjectRecommendations({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = QK.projectRecommendations(projectId);
  const { data: items = [], isError, error, isLoading, isFetching, refetch } = useQuery({ queryKey, queryFn: () => getProjectRecommendations(projectId) });
  const [refreshing, setRefreshing] = useState(false);
  const highest = Math.max(...items.map((item) => item.score));

  async function refresh() {
    setRefreshing(true);
    try {
      queryClient.setQueryData(queryKey, await getProjectRecommendations(projectId, true));
      notifySuccess("Recomendaciones actualizadas");
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Recomendaciones</p>
          <h3>Carnalitos sugeridos</h3>
        </div>
        {canEdit ? (
          <div className="panel-actions">
            <button className="button button-secondary" type="button" onClick={refresh} disabled={refreshing}>{refreshing ? "Calculando..." : "Recalcular"}</button>
          </div>
        ) : null}
      </div>
      {isError ? (
        <AvisoBloque que="las recomendaciones" error={error} onRetry={() => void refetch()} retrying={isFetching} />
      ) : isLoading ? (
        <p className="muted-small" role="status">Cargando recomendaciones…</p>
      ) : items.length === 0 ? (
        <div className="empty-state">No hay recomendaciones disponibles.</div>
      ) : (
        <div className="card-grid">
          {items.map((item) => {
            const isHighest = item.score === highest;
            const Icon = isHighest ? Medal : UserRound;
            return (
              <article className="card" key={item.id}>
                <div className="card-header">
                  <div className="card-title">
                    <strong>{item.user_name || item.user_email || `#${item.user_id}`}</strong>
                    <span className="card-subtitle inline-flex items-center gap-1">
                      <Icon size={16} aria-hidden="true" className="flex-none" />
                      {isHighest ? "Mayor puntuación" : "Puntuación"} {item.score.toFixed(2)}
                    </span>
                  </div>
                  <span className="badge badge-approved">{!item.status || item.status === "suggested" ? "Sugerido" : item.status}</span>
                </div>
                <p className="card-subtitle">Coincidencias: {matchCount(item.reason_json)}</p>
              </article>
            );
          })}
        </div>
      )}
    </article>
  );
}
