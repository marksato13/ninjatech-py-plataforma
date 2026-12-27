import { AlertTriangle, CalendarClock } from "lucide-react";
import type { ProjectItem, WorkWindowItem, WorkWindowStatus } from "@/lib/api";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { WW_IMPACT, WW_STATUS, fecha } from "./datos";
import s from "./ventanas.module.css";

type FiltrosProps = {
  modo: "staff" | "client";
  pendientes: number;
  proyectos: ProjectItem[] | null;
  filtros: { estado: WorkWindowStatus | ""; proyecto: string };
  onEstado: (estado: WorkWindowStatus | "") => void;
  onProyecto: (proyecto: string) => void;
  onPedir: (() => void) | null;
};

/** Pendientes, filtros con su etiqueta y el botón para pedir una ventana. */
export function FiltrosVentanas({ modo, pendientes, proyectos, filtros, onEstado, onProyecto, onPedir }: FiltrosProps) {
  return (
    <div className={s.barra}>
      {pendientes > 0 && <span className="badge badge-pending">{pendientes} {modo === "client" ? "por autorizar" : "esperando al cliente"}</span>}
      {proyectos && (
        <label className={s.filtro}>Proyecto
          <select value={filtros.proyecto} onChange={(e) => onProyecto(e.target.value)}>
            <option value="">Todos los proyectos</option>
            {proyectos.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <label className={s.filtro}>Estado
        <select value={filtros.estado} onChange={(e) => onEstado(e.target.value as WorkWindowStatus | "")}>
          <option value="">Todos los estados</option>
          {(Object.keys(WW_STATUS) as WorkWindowStatus[]).map((k) => <option key={k} value={k}>{WW_STATUS[k].label}</option>)}
        </select>
      </label>
      {onPedir && (
        <button className={`button button-primary ${s.conIcono}`} type="button" onClick={onPedir}>
          <CalendarClock size={14} aria-hidden /> Pedir ventana
        </button>
      )}
    </div>
  );
}

type TableroProps = {
  ventanas: WorkWindowItem[];
  carga: { cargando: boolean; error: Error | null; reintentando: boolean; onReintentar: () => void };
  vacio: string;
  nombreProyecto: (id: number) => string;
  onAbrir: (ventana: WorkWindowItem) => void;
};

/** La lista de ventanas, con las horas en hora de Lima. */
export function TableroVentanas({ ventanas, carga, vacio, nombreProyecto, onAbrir }: TableroProps) {
  if (carga.cargando) return <LoadingState>Cargando…</LoadingState>;
  if (carga.error) return <ErrorState onRetry={carga.onReintentar} retrying={carga.reintentando}>No se pudieron cargar las ventanas de trabajo: {carga.error.message}</ErrorState>;
  if (ventanas.length === 0) return <EmptyState icon={CalendarClock} title={vacio} />;
  return (
    <div className="table-like">
      <div className="table-row table-head !grid-cols-[1.4fr_1fr_1.2fr_112px_172px] max-[1100px]:!grid-cols-[minmax(0,1fr)] max-[1100px]:!hidden">
        <span>Cambio</span><span>Proyecto</span><span>Cuándo (hora de Lima)</span><span>Impacto</span><span>Estado</span>
      </div>
      {ventanas.map((w) => (
        <button type="button" key={w.id} onClick={() => onAbrir(w)}
          className={`table-row !grid-cols-[1.4fr_1fr_1.2fr_112px_172px] max-[1100px]:!grid-cols-[minmax(0,1fr)] text-[color:var(--text)] [font:inherit] [overflow-wrap:anywhere] ${s.fila}`}>
          <span>
            <div className={s.titulo}>
              {w.is_emergency && <AlertTriangle size={12} role="img" aria-label="Emergencia" className={s.emergencia} />}
              {w.title}
            </div>
            <div className="muted-small">{w.systems_affected || "—"}</div>
          </span>
          <span className={s.celda}>{nombreProyecto(w.project_id)}</span>
          <span className={s.cuando}>{fecha(w.starts_at)} → {fecha(w.ends_at)}</span>
          <span><span className={`badge ${WW_IMPACT[w.impact]?.cls ?? "badge-draft"}`}>{WW_IMPACT[w.impact]?.label ?? w.impact}</span></span>
          <span><span className={`badge ${WW_STATUS[w.status]?.cls ?? "badge-draft"}`}>{WW_STATUS[w.status]?.label ?? w.status}</span></span>
        </button>
      ))}
    </div>
  );
}
