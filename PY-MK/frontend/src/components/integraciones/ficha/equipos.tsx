import type { DeviceItem } from "@/lib/api";
import { getDeviceStatusLabel } from "@/lib/labels";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { LoadingState } from "@/components/ui/query-state";

import { BloqueCaido } from "./bloque-caido";
import type { Consulta } from "./consulta";
import { plural } from "./datos";
import styles from "./ficha.module.css";

export const COLUMNAS = "!grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]";

export function EquiposConsola({ equipos }: { equipos: Consulta<DeviceItem[]> }) {
  const lista = equipos.data ?? [];
  const listo = !equipos.isLoading && !equipos.isError;
  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Inventario</p><h3>Equipos asociados</h3></div>
        {listo ? <span className={styles.nota}>{plural(lista.length, "equipo", "equipos")}</span> : null}
      </div>
      {equipos.isLoading ? (
        <LoadingState>Cargando equipos…</LoadingState>
      ) : equipos.isError ? (
        <BloqueCaido que="los equipos" error={equipos.error} onRetry={() => void equipos.refetch()} retrying={equipos.isFetching} />
      ) : lista.length === 0 ? (
        <div className="empty-state">Esta consola no tiene equipos.</div>
      ) : (
        <div className="table-like">
          <div className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}><span>Equipo</span><span>Tipo</span><span>IP</span><span>Etiqueta</span><span>Estado</span></div>
          {lista.map((equipo) => (
            <div className={`table-row ${COLUMNAS} max-[900px]:!grid-cols-1`} key={equipo.id}>
              <span>{equipo.hostname}</span>
              <span>{equipo.device_type || "—"}</span>
              <span>{equipo.ip_address || "—"}</span>
              <span>{equipo.asset_tag || "—"}</span>
              <span><span className={`badge ${getStatusBadgeClass(equipo.status)}`}>{getDeviceStatusLabel(equipo.status)}</span></span>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
