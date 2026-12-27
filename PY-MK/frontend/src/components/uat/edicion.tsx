import type { ComponentProps } from "react";
import type { CasoAceptacion, CasoAceptacionInput } from "@/lib/api";
import { Modal } from "@/components/ui/modal";
import { SelectorRequisitos } from "./cobertura";
import s from "./uat.module.css";

type Props = {
  abierto: boolean;
  editando: CasoAceptacion | null;
  form: CasoAceptacionInput;
  onCambio: (cambio: Partial<CasoAceptacionInput>) => void;
  /** Un caso aprobado solo cambia sus requisitos. */
  soloRequisitos: boolean;
  requisitos: Omit<ComponentProps<typeof SelectorRequisitos>, "guardando"> | null;
  estado: { valido: boolean; guardando: boolean };
  on: { enviar: () => void; cerrar: () => void };
};

/**
 * Alta o edición de un caso de prueba. Solo equipo. Lo escrito vive en la pantalla:
 * si falla el guardado, el diálogo sigue abierto con todo.
 */
export function FormularioCaso({ abierto, editando, form, onCambio, soloRequisitos, requisitos, estado, on }: Props) {
  const { valido, guardando } = estado;
  return (
    <Modal isOpen={abierto} title={soloRequisitos ? "Requisitos del caso" : editando ? "Editar caso de prueba" : "Nuevo caso de prueba"} onClose={on.cerrar}>
      <form className="entity-form" onSubmit={(e) => { e.preventDefault(); if (valido && !guardando) on.enviar(); }}>
        {!soloRequisitos ? (
          <>
            <label>Título del caso
              <input value={form.title} onChange={(e) => onCambio({ title: e.target.value })} placeholder="Por ejemplo: registrar una venta" maxLength={200} disabled={guardando} required />
            </label>
            <label>Pasos
              <textarea value={form.steps} onChange={(e) => onCambio({ steps: e.target.value })} placeholder={"Uno por línea:\n1. Entra a Ventas\n2. Pulsa Nueva venta…"} rows={4} maxLength={4000} disabled={guardando} required />
            </label>
            <label>Resultado esperado
              <textarea value={form.expected} onChange={(e) => onCambio({ expected: e.target.value })} placeholder="Qué debería ver el cliente si todo va bien" rows={3} maxLength={2000} disabled={guardando} required />
            </label>
            {editando?.status === "observado" ? <span className="muted-small">Si cambias la prueba, vuelve a pendiente.</span> : null}
          </>
        ) : null}
        {requisitos ? <SelectorRequisitos {...requisitos} guardando={guardando} /> : null}
        <div className={`panel-actions ${s.acciones}`}>
          <button className="button button-primary" type="submit" disabled={!valido || guardando}>
            {guardando ? "Guardando…" : editando ? "Guardar cambios" : "Añadir caso"}
          </button>
          <button className="button button-ghost" type="button" disabled={guardando} onClick={on.cerrar}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}
