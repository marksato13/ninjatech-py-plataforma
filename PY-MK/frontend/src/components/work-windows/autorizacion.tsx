import { useState } from "react";
import { Undo2 } from "lucide-react";
import { changeWorkWindowStatus, decideWorkWindow, type WorkWindowItem } from "@/lib/api";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { WW_IMPACT, WW_STATUS, fecha } from "./datos";
import s from "./ventanas.module.css";

type Props = {
  ventana: WorkWindowItem;
  modo: "staff" | "client";
  proyecto: string;
  onCambio: (ventana: WorkWindowItem) => void;
};

/**
 * El detalle de una ventana. El cliente la autoriza o la rechaza; el equipo la inicia, la
 * completa, la vuelve atrás o la cancela. Las horas, en hora de Lima.
 */
export function DetalleVentana({ ventana: w, modo, proyecto, onCambio }: Props) {
  const [nota, setNota] = useState("");
  const [comentario, setComentario] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function cambiarEstado(status: "in_progress" | "completed" | "rolled_back" | "cancelled") {
    if (status === "rolled_back" && !nota.trim()) {
      notifyError("Falta la nota", "Explica qué pasó y cómo quedó el sistema antes de registrar la vuelta atrás.");
      return;
    }
    if (status === "cancelled" && !(await confirmAction({ title: "¿Cancelar la ventana?", text: "El cliente verá que se canceló." }))) return;
    setEnviando(true);
    try {
      const updated = await changeWorkWindowStatus(w.id, { status, note: nota.trim() || null });
      setNota("");
      onCambio(updated);
      notifySuccess(WW_STATUS[updated.status].label);
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setEnviando(false);
    }
  }

  async function decidir(aprobar: boolean) {
    if (!aprobar && !comentario.trim()) {
      notifyError("Falta el motivo", "Para rechazar, cuéntanos por qué o qué fecha te conviene.");
      return;
    }
    if (aprobar && !(await confirmAction({
      title: "¿Autorizas esta ventana?",
      text: `Autorizas a Ninja Tech a trabajar en ${w.systems_affected || "los sistemas indicados"} entre ${fecha(w.starts_at)} y ${fecha(w.ends_at)}, hora de Lima.`,
    }))) return;
    setEnviando(true);
    try {
      const updated = await decideWorkWindow(w.id, { approve: aprobar, comment: comentario.trim() || null });
      setComentario("");
      onCambio(updated);
      notifySuccess(aprobar ? "Ventana autorizada" : "Ventana rechazada");
    } catch (err) {
      notifyError("No se pudo registrar tu decisión", err instanceof Error ? err.message : undefined);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="entity-form">
      <div className={s.insignias}>
        <span className={`badge ${WW_STATUS[w.status]?.cls}`}>{WW_STATUS[w.status]?.label}</span>
        <span className={`badge ${WW_IMPACT[w.impact]?.cls}`}>{WW_IMPACT[w.impact]?.label}</span>
        {w.is_emergency && <span className="badge badge-rejected">Emergencia</span>}
      </div>
      <dl className={s.dl}>
        <dt className="muted-small">Proyecto</dt><dd>{proyecto}</dd>
        <dt className="muted-small">Inicio (hora de Lima)</dt><dd>{fecha(w.starts_at)}</dd>
        <dt className="muted-small">Fin, hora límite (hora de Lima)</dt><dd>{fecha(w.ends_at)}</dd>
        <dt className="muted-small">Sistemas afectados</dt><dd>{w.systems_affected || "—"}</dd>
        <dt className="muted-small">Qué se hará</dt><dd className={s.preformateado}>{w.change_description}</dd>
        <dt className="muted-small">Plan de vuelta atrás</dt><dd className={s.preformateado}>{w.rollback_plan}</dd>
        {w.client_decision_at && (
          <><dt className="muted-small">Decisión del cliente</dt><dd>{fecha(w.client_decision_at)}{w.client_comment ? `: ${w.client_comment}` : ""}</dd></>
        )}
        {w.execution_note && <><dt className="muted-small">Nota de ejecución</dt><dd className={s.preformateado}>{w.execution_note}</dd></>}
      </dl>

      {modo === "client" && w.status === "requested" && (
        <>
          <label>Comentario (obligatorio si rechazas: motivo o fecha alternativa)
            <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={3} />
          </label>
          <div className={s.decision}>
            <button className="button button-primary" type="button" disabled={enviando} onClick={() => decidir(true)}>Autorizar</button>
            <button className="button button-danger" type="button" disabled={enviando} onClick={() => decidir(false)}>Rechazar</button>
          </div>
        </>
      )}

      {modo === "staff" && (
        <>
          {w.status === "in_progress" && (
            <label>Nota de ejecución (obligatoria si vuelves atrás: qué falló y cómo quedó)
              <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={3} />
            </label>
          )}
          <div className={s.acciones}>
            {w.status === "approved" && <button className="button button-primary" type="button" disabled={enviando} onClick={() => cambiarEstado("in_progress")}>Iniciar</button>}
            {w.status === "in_progress" && (
              <>
                <button className="button button-primary" type="button" disabled={enviando} onClick={() => cambiarEstado("completed")}>Completar</button>
                <button className={`button button-secondary ${s.conIcono}`} type="button" disabled={enviando} onClick={() => cambiarEstado("rolled_back")}>
                  <Undo2 size={13} aria-hidden /> Volver atrás
                </button>
              </>
            )}
            {(w.status === "requested" || w.status === "approved") && (
              <button className="button button-ghost" type="button" disabled={enviando} onClick={() => cambiarEstado("cancelled")}>Cancelar ventana</button>
            )}
          </div>
          {w.status === "requested" && <p className={`muted-small ${s.sinMargen}`}>Esperando la autorización del cliente: hasta entonces no se puede iniciar.</p>}
        </>
      )}
    </div>
  );
}
