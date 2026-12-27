import { useState } from "react";
import { Trash2 } from "lucide-react";
import { updateDeployment, type Despliegue, type ResultadoDespliegue } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { ENTORNO, RESULTADO, fechaCorta, mensajeError } from "./etiquetas";
import { EntornoMarca } from "./entorno-marca";
import s from "./ninja-dev.module.css";

type Props = {
  despliegue: Despliegue;
  sistemas: Parameters<typeof EntornoMarca>[0]["sistemas"];
  puedeQuitar: boolean;
  onCorregido: (despliegue: Despliegue) => void;
  onQuitar: () => void;
};

/** El detalle de un despliegue, con su corrección. Lo escrito se conserva si falla el guardado. */
export function DetalleDespliegue({ despliegue: d, sistemas, puedeQuitar, onCorregido, onQuitar }: Props) {
  const [edit, setEdit] = useState<{ result: ResultadoDespliegue; summary: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    if (!edit || guardando) return;
    setGuardando(true);
    try {
      const nuevo = await updateDeployment(d.id, { result: edit.result, summary: edit.summary.trim() });
      setEdit(null);
      onCorregido(nuevo);
      notifySuccess("Despliegue corregido");
    } catch (err) {
      notifyError("No se pudo corregir", mensajeError(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="entity-form">
      <div className={s.etiquetas}>
        <span className={`badge ${ENTORNO[d.environment_kind].cls}`}><EntornoMarca despliegue={d} sistemas={sistemas} /></span>
        <span className={`badge ${RESULTADO[d.result].cls}`}>{RESULTADO[d.result].label}</span>
        {d.published_update_id && <span className="badge badge-info">Publicado en la bitácora</span>}
      </div>
      <dl className={s.dl}>
        <dt className="muted-small">Cuándo</dt><dd>{fechaCorta(d.deployed_at)}</dd>
        <dt className="muted-small">Quién</dt><dd>{d.deployed_by_name ?? "—"}</dd>
        <dt className="muted-small">Qué cambió</dt><dd className={s.preformateado}>{d.summary}</dd>
        <dt className="muted-small">Respaldo hecho</dt><dd>{d.backup_done ? "Sí" : "No"}</dd>
        <dt className="muted-small">Prueba de humo</dt><dd>{d.smoke_test_passed ? "Pasó" : "No"}</dd>
        <dt className="muted-small">Plan de vuelta atrás</dt>
        <dd className={s.preformateado}>{d.rollback_plan || (d.rollback_plan_written ? "Escrito (fuera de la plataforma)" : "—")}</dd>
      </dl>
      <p className={`muted-small ${s.sinMargen}`}>
        El checklist es interno: el cliente solo ve versión, fecha y resumen de lo que llegó a producción.
      </p>

      {edit ? (
        <>
          <label>Resultado
            <select value={edit.result} onChange={(e) => setEdit({ ...edit, result: e.target.value as ResultadoDespliegue })}>
              {(Object.keys(RESULTADO) as ResultadoDespliegue[]).map((k) => <option key={k} value={k}>{RESULTADO[k].label}</option>)}
            </select>
          </label>
          <label>Qué cambió
            <textarea value={edit.summary} onChange={(e) => setEdit({ ...edit, summary: e.target.value })} rows={3} maxLength={500} />
          </label>
          <div className={s.barra}>
            <button className="button button-primary" type="button" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
            <button className="button button-ghost" type="button" disabled={guardando} onClick={() => setEdit(null)}>Cancelar</button>
          </div>
        </>
      ) : (
        <div className={s.barra}>
          {d.can_edit && (
            <button className="button button-secondary" type="button" onClick={() => setEdit({ result: d.result, summary: d.summary })}>Corregir</button>
          )}
          {puedeQuitar && (
            <button className={`button button-ghost ${s.conIcono}`} type="button" onClick={onQuitar}>
              <Trash2 size={13} aria-hidden /> Quitar registro
            </button>
          )}
        </div>
      )}
    </div>
  );
}
