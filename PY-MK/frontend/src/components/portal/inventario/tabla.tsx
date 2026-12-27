import { Server } from "lucide-react";

import type { DeviceItem } from "@/lib/api";
import { getDeviceStatusLabel } from "@/lib/labels";
import { EmptyState } from "@/components/ui/empty-state";
import { ConMarca } from "@/components/ui/marca-icono";
import { typeKey } from "./datos";
import { IconoTipo } from "./filtros";
import styles from "./inventario.module.css";

const COLUMNAS = "!grid-cols-[24px_minmax(0,1fr)_150px_minmax(0,160px)_150px] max-[900px]:!grid-cols-[24px_minmax(0,1fr)] max-[900px]:[&>:nth-child(n+3)]:col-start-2";

type Props = {
  equipos: DeviceItem[];
  /** No hay ningún equipo registrado, con o sin filtros. */
  sinEquipos: boolean;
  onQuitarFiltros?: () => void;
};

/** La tabla, o por qué está vacía: sin equipos y sin coincidencias se dicen distinto. */
export function TablaInventario({ equipos, sinEquipos, onQuitarFiltros }: Props) {
  if (sinEquipos) {
    return (
      <EmptyState icon={Server} title="Aún no hay equipos registrados"
        description="Aquí aparecerán los dispositivos que tu equipo de soporte registre en cada sede." />
    );
  }
  if (equipos.length === 0) {
    return (
      <EmptyState icon={Server} title="Ningún equipo coincide con estos filtros"
        description="Prueba con otro filtro o quítalos para ver todo el inventario."
        action={onQuitarFiltros ? { label: "Quitar filtros", onClick: onQuitarFiltros } : undefined} />
    );
  }
  return (
    <div className="table-like">
      <div className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}>
        <span></span>
        <span>Nombre del equipo</span>
        <span>Tipo</span>
        <span>Marca / Modelo</span>
        <span>Estado</span>
      </div>
      {equipos.map((device) => {
        const tono = styles[device.status] ?? styles.otro;
        return (
          <div className={`table-row ${COLUMNAS} [overflow-wrap:anywhere]`} key={device.id}>
            <span className={`${styles.icono} ${tono}`}><IconoTipo tipo={device.device_type} /></span>
            <span className={styles.nombre}>{device.hostname}</span>
            <span className="muted-small"><span className={styles.rotulo}>Tipo: </span>{typeKey(device.device_type)}</span>
            <span className={styles.marca}>
              {device.vendor && <div><ConMarca nombre={device.vendor} size={14} /></div>}
              {device.model && <div className={styles.modelo}>{device.model}</div>}
              {!device.vendor && !device.model && <span className={styles.sinMarca}>Sin marca ni modelo</span>}
            </span>
            <span className={styles.estado}>
              <span className={styles.rotulo}>Estado: </span>
              <span className={tono}>{getDeviceStatusLabel(device.status)}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
