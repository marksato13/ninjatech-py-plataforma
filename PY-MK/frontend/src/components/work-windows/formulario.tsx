import { useState } from "react";
import { requestWorkWindow, type ProjectItem, type WorkWindowImpact } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { Modal } from "@/components/ui/modal";
import { ANTICIPACION_HORAS, FORM_VACIO, horasHasta, limaAIso, problemaVentana, type FormVentana } from "./datos";
import s from "./ventanas.module.css";

type Props = {
  abierto: boolean;
  onCerrar: () => void;
  onPedida: () => void;
  proyectoFijo?: number;
  proyectos: ProjectItem[];
  esAdmin: boolean;
};

/**
 * Pedir una ventana. Inicio y fin se eligen y se envían en hora de Lima, aunque el equipo
 * esté en otra zona. Queda montada con el diálogo cerrado: lo escrito no se pierde.
 */
export function PedirVentana({ abierto, onCerrar, onPedida, proyectoFijo, proyectos, esAdmin }: Props) {
  const vacio = { ...FORM_VACIO, project_id: proyectoFijo ? String(proyectoFijo) : "" };
  const [form, setForm] = useState<FormVentana>(vacio);
  const [guardando, setGuardando] = useState(false);
  const poner = (cambio: Partial<FormVentana>) => setForm((f) => ({ ...f, ...cambio }));
  const prontoSinEmergencia = Boolean(form.starts_at) && !form.is_emergency && horasHasta(form.starts_at) < ANTICIPACION_HORAS;

  async function pedir() {
    if (guardando) return;
    const problema = problemaVentana(form);
    if (problema) {
      notifyError(...problema);
      return;
    }
    setGuardando(true);
    try {
      await requestWorkWindow({
        project_id: Number(form.project_id), title: form.title, change_description: form.change_description,
        systems_affected: form.systems_affected || null, impact: form.impact, rollback_plan: form.rollback_plan,
        is_emergency: esAdmin ? form.is_emergency : false,
        starts_at: limaAIso(form.starts_at) as string, ends_at: limaAIso(form.ends_at) as string,
      });
      onPedida();
      notifySuccess("Ventana pedida", "El cliente la verá en su portal para aprobarla o rechazarla.");
      onCerrar();
      setForm(vacio);
    } catch (err) {
      notifyError("No se pudo pedir la ventana", err instanceof Error ? err.message : undefined);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal isOpen={abierto} title="Pedir ventana de trabajo" onClose={() => { if (!guardando) onCerrar(); }}>
      <div className="entity-form">
        <p className={`muted-small ${s.sinMargen}`}>
          Se pide con al menos {ANTICIPACION_HORAS} h de anticipación. El cliente la autoriza desde su portal; sin su autorización no se puede iniciar.
        </p>
        {!proyectoFijo && (
          <label>Proyecto
            <select value={form.project_id} onChange={(e) => poner({ project_id: e.target.value })}>
              <option value="">Elige un proyecto</option>
              {proyectos.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label>Título del cambio
          <input value={form.title} onChange={(e) => poner({ title: e.target.value })} maxLength={160} />
        </label>
        <label>Qué se va a hacer, paso a paso
          <textarea value={form.change_description} onChange={(e) => poner({ change_description: e.target.value })} rows={3} />
        </label>
        <label>Sistemas afectados
          <input value={form.systems_affected} onChange={(e) => poner({ systems_affected: e.target.value })} placeholder="Por ejemplo: FortiGate principal, VPN de sucursales" maxLength={500} />
        </label>
        <label>Impacto
          <select value={form.impact} onChange={(e) => poner({ impact: e.target.value as WorkWindowImpact })}>
            <option value="low">Impacto bajo: sin corte esperado</option>
            <option value="medium">Impacto medio: cortes breves posibles</option>
            <option value="high">Impacto alto: corte del servicio durante la ventana</option>
          </select>
        </label>
        <label>Plan de vuelta atrás: cómo se deja todo como estaba si algo falla
          <textarea value={form.rollback_plan} onChange={(e) => poner({ rollback_plan: e.target.value })} rows={3} />
        </label>
        <div className="form-grid form-grid--2">
          <label className="muted-small">Inicio, en hora de Lima
            <input type="datetime-local" value={form.starts_at} onChange={(e) => poner({ starts_at: e.target.value })} />
          </label>
          <label className="muted-small">Fin (hora límite), en hora de Lima
            <input type="datetime-local" value={form.ends_at} onChange={(e) => poner({ ends_at: e.target.value })} />
          </label>
        </div>
        {prontoSinEmergencia && (
          <p className={`muted-small ${s.peligro}`} role="status">
            Faltan menos de {ANTICIPACION_HORAS} h para el inicio: elige otra fecha{esAdmin ? " o márcala como emergencia" : ""}.
          </p>
        )}
        {esAdmin && (
          <label className="toggle-switch">
            <input type="checkbox" checked={form.is_emergency} onChange={(e) => poner({ is_emergency: e.target.checked })} />
            <span className="toggle-track"><span className="toggle-thumb" /></span>
            <span className={s.textoInterruptor}>Emergencia (se salta las {ANTICIPACION_HORAS} h; el cliente igual la autoriza)</span>
          </label>
        )}
        <button className="button button-primary" type="button" disabled={guardando} onClick={pedir}>{guardando ? "Enviando…" : "Enviar petición"}</button>
      </div>
    </Modal>
  );
}
