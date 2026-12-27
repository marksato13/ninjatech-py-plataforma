import type { Requisito, RequisitoInput, TipoRequisito } from "@/lib/api";
import { Modal } from "@/components/ui/modal";
import { TIPOS } from "./datos";
import s from "./requisitos.module.css";

type FormProps = {
  abierto: boolean;
  form: RequisitoInput | null;
  editando: Requisito | null;
  ocupado: boolean;
  onCambio: (form: RequisitoInput) => void;
  onGuardar: () => void;
  onCerrar: () => void;
};

/** Alta o edición de un requisito del borrador. Solo equipo. */
export function FormularioRequisito({ abierto, form, editando, ocupado, onCambio, onGuardar, onCerrar }: FormProps) {
  return (
    <Modal isOpen={abierto} title={editando ? `Editar ${editando.code}` : "Nuevo requisito"} onClose={onCerrar}>
      {form ? (
        <form className="entity-form" onSubmit={(e) => { e.preventDefault(); if (!ocupado) onGuardar(); }}>
          {editando ? null : (
            <label className={s.campo}>
              <span className="muted-small">Tipo</span>
              <select value={form.kind} onChange={(e) => onCambio({ ...form, kind: e.target.value as TipoRequisito })}>
                {TIPOS.map((t) => <option key={t.clave} value={t.clave}>{t.uno}</option>)}
              </select>
            </label>
          )}
          <label className={s.campo}>
            <span className="muted-small">Requisito</span>
            <input value={form.title} onChange={(e) => onCambio({ ...form, title: e.target.value })} placeholder="Ver el programa de la semana por día" minLength={3} maxLength={200} required />
          </label>
          <label className={s.campo}>
            <span className="muted-small">Detalle (opcional)</span>
            <textarea value={form.detail ?? ""} onChange={(e) => onCambio({ ...form, detail: e.target.value })} rows={4} maxLength={4000} />
          </label>
          {form.kind === "fuera" ? null : (
            <label className={s.campo}>
              <span className="muted-small">Prioridad</span>
              <select value={form.priority} onChange={(e) => onCambio({ ...form, priority: e.target.value as RequisitoInput["priority"] })}>
                <option value="imprescindible">Imprescindible</option>
                <option value="despues">Para después</option>
              </select>
            </label>
          )}
          <label className={s.campo}>
            <span className="muted-small">Nota interna (el cliente no la ve)</span>
            <input value={form.source_note ?? ""} onChange={(e) => onCambio({ ...form, source_note: e.target.value })} placeholder="De dónde sale: reunión, audio y minuto" maxLength={500} />
          </label>
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={form.title.trim().length < 3 || ocupado}>
              {ocupado ? "Guardando…" : editando ? "Guardar cambios" : "Añadir requisito"}
            </button>
            <button className="button button-ghost" type="button" onClick={onCerrar}>Cancelar</button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}

type ResumenProps = { abierto: boolean; resumen: string | null; ocupado: boolean; onCambio: (texto: string) => void; onGuardar: () => void; onCerrar: () => void };

/** El resumen de la versión en borrador. Solo equipo. */
export function ResumenVersion({ abierto, resumen, ocupado, onCambio, onGuardar, onCerrar }: ResumenProps) {
  return (
    <Modal isOpen={abierto} title="Resumen de la versión" onClose={onCerrar}>
      <form className="entity-form" onSubmit={(e) => { e.preventDefault(); if (!ocupado) onGuardar(); }}>
        <label className={s.campo}>
          <span className="muted-small">Qué problema se resuelve y para quién</span>
          <textarea value={resumen ?? ""} onChange={(e) => onCambio(e.target.value)} rows={6} maxLength={4000} />
        </label>
        <div className="panel-actions">
          <button className="button button-primary" type="submit" disabled={ocupado}>{ocupado ? "Guardando…" : "Guardar resumen"}</button>
          <button className="button button-ghost" type="button" onClick={onCerrar}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}
