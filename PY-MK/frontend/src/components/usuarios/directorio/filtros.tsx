import type { DashboardUser } from "@/lib/api";

import { gruposDe, type FiltrosUsuarios } from "./datos";
import styles from "./directorio.module.css";

const FECHAS = [
  ["creadoDesde", "Creado desde"], ["creadoHasta", "Creado hasta"],
  ["actualizadoDesde", "Actualizado desde"], ["actualizadoHasta", "Actualizado hasta"],
] as const;

type Props = {
  usuarios: DashboardUser[];
  filtros: FiltrosUsuarios;
  total: number;
  onCambio: (cambio: Partial<FiltrosUsuarios>) => void;
  onLimpiar: () => void;
};

export function FiltrosDeUsuarios({ usuarios, filtros, total, onCambio, onLimpiar }: Props) {
  const activos = usuarios.filter((u) => u.is_active).length;
  return (
    <div className="panel filters-panel">
      <div className={styles.filtros}>
        <label className="form-field">
          Buscar
          <input className="input" type="search" placeholder="Nombre, correo, cargo o rol" value={filtros.buscar}
            onChange={(event) => onCambio({ buscar: event.target.value })} />
        </label>
        <label className="form-field">
          Estado
          <select className="input" value={filtros.estado} onChange={(event) => onCambio({ estado: event.target.value })}>
            <option value="">Todos los estados</option>
            <option value="active">Activos ({activos})</option>
            <option value="inactive">Inactivos ({usuarios.length - activos})</option>
          </select>
        </label>
      </div>
      <div className={styles.pastillas} role="group" aria-label="Rol">
        <button type="button" className={styles.pastilla} aria-pressed={!filtros.rol} onClick={() => onCambio({ rol: "" })}>
          Todos ({usuarios.length})
        </button>
        {gruposDe(usuarios).map((r) => (
          <button key={r.value} type="button" className={styles.pastilla} aria-pressed={filtros.rol === r.value}
            onClick={() => onCambio({ rol: filtros.rol === r.value ? "" : r.value })}>
            {r.label} ({r.usuarios.length})
          </button>
        ))}
      </div>
      <div className="stack-row">
        <span className="muted-small" role="status">{total === 1 ? "1 usuario" : `${total} usuarios`}</span>
        {Object.values(filtros).some(Boolean) ? (
          <button className="button button-ghost" type="button" onClick={onLimpiar}>Limpiar filtros</button>
        ) : null}
      </div>
      <details className={styles.fechas}>
        <summary className="cursor-pointer">Filtrar por fechas</summary>
        <div className={styles.filtros}>
          {FECHAS.map(([campo, nombre]) => (
            <label key={campo} className="form-field">
              {nombre}
              <input className="input" type="date" value={filtros[campo]} onChange={(event) => onCambio({ [campo]: event.target.value })} />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}
