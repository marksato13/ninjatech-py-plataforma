import type { ReactNode } from "react";
import { FolderKanban } from "lucide-react";
import type { ProjectItem } from "@/lib/api";
import { clasificarFallo } from "@/components/ordenes/estado-detalle";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { KANBAN_COLUMNS, type Vista } from "./datos";
import s from "./listado.module.css";

type Props = {
  proyectos: ProjectItem[];
  /** Hay proyectos, aunque los filtros no dejen ver ninguno. */
  hayProyectos: boolean;
  vista: Vista;
  carga: { cargando: boolean; error: unknown; reintentando: boolean; onReintentar: () => void };
  vacio: { titulo: string; onCrear?: () => void };
  onQuitarFiltros: () => void;
  tarjeta: (proyecto: ProjectItem) => ReactNode;
};

/** Los cuatro estados del listado y sus dos vistas: cuadrícula y tablero por estado. */
export function ListadoProyectos({ proyectos, hayProyectos, vista, carga, vacio, onQuitarFiltros, tarjeta }: Props) {
  if (carga.cargando) return <LoadingState>Cargando proyectos…</LoadingState>;
  if (carga.error) {
    const fallo = clasificarFallo(carga.error);
    return (
      <ErrorState onRetry={fallo === "conexion" ? carga.onReintentar : undefined} retrying={carga.reintentando}>
        {fallo === "sesion" ? "Tu sesión terminó. Vuelve a entrar para ver los proyectos."
          : fallo === "no-encontrado" ? "No tienes acceso al listado de proyectos."
            : "No se pudieron cargar los proyectos."}
      </ErrorState>
    );
  }
  if (proyectos.length === 0 && hayProyectos) {
    return (
      <div className="empty-state">
        Ningún proyecto coincide con los filtros.{" "}
        <button type="button" className="button button-ghost button-sm" onClick={onQuitarFiltros}>Quitar filtros</button>
      </div>
    );
  }
  if (proyectos.length === 0) {
    return (
      <EmptyState icon={FolderKanban} title={vacio.titulo}
        description="Un proyecto agrupa el trabajo para un cliente: miembros, requerimientos y entregables."
        action={vacio.onCrear ? { label: "Nuevo proyecto", onClick: vacio.onCrear } : undefined} />
    );
  }
  if (vista === "kanban") {
    return (
      <div role="region" aria-label="Tablero de proyectos" tabIndex={0} className={s.tablero}>
        {KANBAN_COLUMNS.map((col) => {
          const deLaColumna = proyectos.filter((item) => (item.status ?? "").toLowerCase() === col.key);
          return (
            <div key={col.key} className={s.columna} data-estado={col.key}>
              <div className={s.cabeceraColumna}>
                <span className={s.tituloColumna}>{col.label}</span>
                <span className={s.cuenta}>{deLaColumna.length}</span>
              </div>
              <div className={s.tarjetas}>
                {deLaColumna.length === 0 ? <span className={s.sinProyectos}>Sin proyectos</span> : deLaColumna.map(tarjeta)}
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  return <div className={`card-grid ${s.cuadricula}`}>{proyectos.map(tarjeta)}</div>;
}
