import type { ReactNode } from "react";
import { ClipboardCheck } from "lucide-react";
import type { VistaAceptacion } from "@/lib/api";
import type { Modo } from "./datos";
import s from "./uat.module.css";

export function Resumen({ vista }: { vista: VistaAceptacion }) {
  const { summary } = vista;
  return (
    <div className={s.fila}>
      <span className={`muted-small ${s.cifras}`}>{summary.aprobado} de {summary.total} aprobados</span>
      {summary.pendiente > 0 ? <span className="badge badge-pending">{summary.pendiente} pendientes</span> : null}
      {summary.observado > 0 ? <span className="badge badge-rejected">{summary.observado} observados</span> : null}
    </div>
  );
}

export function Progreso({ vista }: { vista: VistaAceptacion }) {
  const { total, aprobado } = vista.summary;
  const pct = total ? Math.round((aprobado / total) * 100) : 0;
  return (
    <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Casos aprobados" className={s.barra}>
      {/* El ancho se calcula al dibujar: es lo único que queda en línea. */}
      <div className={s.relleno} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Con todos los casos aprobados, el proyecto está listo para el acta de conformidad. */
export function AvisoActa({ vista, modo, accion }: { vista: VistaAceptacion; modo: Modo; accion?: ReactNode }) {
  if (!vista.summary.ready_for_signoff) return null;
  return (
    <div role="status" className={`${s.tarjeta} ${s.acta}`}>
      <ClipboardCheck size={18} className={s.iconoActa} aria-hidden="true" />
      <div className={s.textoActa}>
        <strong>Listo para el acta de conformidad</strong>
        <span className="muted-small">
          {modo === "equipo"
            ? "Todos los casos están aprobados por el cliente. Ya puedes preparar el acta."
            : "Aprobaste todos los casos. El equipo te enviará el acta de conformidad para cerrar."}
        </span>
      </div>
      {accion}
    </div>
  );
}
