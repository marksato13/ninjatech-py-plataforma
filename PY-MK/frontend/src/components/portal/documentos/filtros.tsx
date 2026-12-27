import type { RefObject } from "react";

import type { DocTypeItem, ProjectItem } from "@/lib/api";
import { hayFiltros, type FiltrosDocumentos } from "./datos";
import styles from "./documentos.module.css";

type Props = {
  filtros: FiltrosDocumentos;
  onChange: (cambio: Partial<FiltrosDocumentos>) => void;
  onLimpiar: () => void;
  buscador: RefObject<HTMLInputElement | null>;
  proyectos?: ProjectItem[];
  tipos?: DocTypeItem[];
  bloqueado: boolean;
  total: number | null;
};

/** Búsqueda y filtros. Un catálogo que no cargó deja su filtro desactivado, no vacío. */
export function FiltrosDocumentos({ filtros, onChange, onLimpiar, buscador, proyectos, tipos, bloqueado, total }: Props) {
  return (
    <div className={styles.filtros}>
      <input
        type="search"
        ref={buscador}
        aria-label="Buscar en título, resumen o vista previa"
        placeholder="Buscar en documentos"
        value={filtros.texto}
        onChange={(event) => onChange({ texto: event.target.value })}
        className={styles.buscar}
      />
      <select aria-label="Filtrar por proyecto" value={filtros.proyecto} onChange={(e) => onChange({ proyecto: e.target.value })} disabled={!proyectos || bloqueado} className={styles.selector}>
        <option value="">Todos los proyectos</option>
        {(proyectos ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <select aria-label="Filtrar por tipo" value={filtros.tipo} onChange={(e) => onChange({ tipo: e.target.value })} disabled={!tipos || bloqueado} className={styles.selector}>
        <option value="">Todos los tipos</option>
        {(tipos ?? []).map((dt) => <option key={dt.id} value={dt.id}>{dt.name}</option>)}
      </select>
      <select aria-label="Filtrar por vigencia" value={filtros.vigencia} onChange={(e) => onChange({ vigencia: e.target.value })}
        disabled={total === null || bloqueado} className={styles.selectorCorto}>
        <option value="">Toda vigencia</option>
        <option value="current">Vigentes y sin vencimiento</option>
        <option value="expired">Vencidos</option>
      </select>
      {hayFiltros(filtros) && (
        <button className="button button-ghost button-sm" type="button" onClick={onLimpiar}>
          Limpiar filtros
        </button>
      )}
      <span className={styles.contador}>
        {total === null ? "" : `${total} documento${total !== 1 ? "s" : ""}`}
      </span>
    </div>
  );
}
