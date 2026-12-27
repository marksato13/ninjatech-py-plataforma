import { Monitor, Network, Router, Server } from "lucide-react";

import type { ClientSiteItem } from "@/lib/api";
import { getDeviceStatusLabel } from "@/lib/labels";
import { familiaIcono, hayFiltros, type FamiliaIcono, type FiltrosInventario } from "./datos";
import styles from "./inventario.module.css";

const ICONOS: Record<FamiliaIcono, typeof Server> = { firewall: Router, server: Server, switch: Network, endpoint: Monitor };

export function IconoTipo({ tipo }: { tipo?: string | null }) {
  const Icono = ICONOS[familiaIcono(tipo)];
  return <Icono size={16} aria-hidden="true" />;
}

type Props = {
  filtros: FiltrosInventario;
  onChange: (cambio: Partial<FiltrosInventario>) => void;
  onLimpiar: () => void;
  byType: Record<string, number>;
  resumen: { tipos: string[]; estados: string[] };
  /** Sin lista de sedes no hay filtro de sede: el inventario se ve completo. */
  sedes?: ClientSiteItem[];
  mostrando: string;
};

/** Accesos por tipo y filtros de estado, tipo y sede. */
export function FiltrosInventario({ filtros, onChange, onLimpiar, byType, resumen, sedes, mostrando }: Props) {
  const tipos = Object.entries(byType).sort((a, b) => b[1] - a[1]);
  return (
    <>
      {tipos.length > 0 && (
        <div className={styles.tipos}>
          {tipos.map(([tipo, cuenta]) => (
            <button key={tipo} type="button" className={styles.tipo} aria-pressed={filtros.tipo === tipo}
              onClick={() => onChange({ tipo: filtros.tipo === tipo ? "" : tipo })}>
              <span className={styles.tipoIcono}><IconoTipo tipo={tipo} /></span>
              {tipo}
              <span className={styles.tipoCuenta}>{cuenta}</span>
            </button>
          ))}
        </div>
      )}

      <article className="panel filters-panel">
        <div className="filters-grid">
          <select aria-label="Filtrar por estado" value={filtros.estado} onChange={(e) => onChange({ estado: e.target.value })}>
            <option value="">Todos los estados</option>
            {resumen.estados.map((st) => <option key={st} value={st}>{getDeviceStatusLabel(st)}</option>)}
          </select>
          <select aria-label="Filtrar por tipo" value={filtros.tipo} onChange={(e) => onChange({ tipo: e.target.value })}>
            <option value="">Todos los tipos</option>
            {resumen.tipos.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {sedes && sedes.length > 1 && (
            <select aria-label="Filtrar por sede" value={filtros.sede} onChange={(e) => onChange({ sede: e.target.value })}>
              <option value="">Todas las sedes</option>
              {sedes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          {hayFiltros(filtros) && (
            <button className="button button-ghost" type="button" onClick={onLimpiar}>Limpiar</button>
          )}
        </div>
        <span className={styles.mostrando}>{mostrando}</span>
      </article>
    </>
  );
}
