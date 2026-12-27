import { Pencil, Send, Trash2 } from "lucide-react";
import { enviarRequisitos, quitarBorradorRequisitos, quitarRequisito, type Requisito, type VersionRequisitos, type VistaRequisitos } from "@/lib/api";
import { confirmAction, confirmDelete } from "@/lib/alerts";
import s from "./requisitos.module.css";

type Ejecutar = (hacer: () => Promise<VistaRequisitos>, hecho: string) => void;

/** Editar o quitar un requisito del borrador. Solo equipo. */
export function AccionesRequisito({ requisito: i, ocupado, onEditar, ejecutar }: { requisito: Requisito; ocupado: boolean; onEditar: () => void; ejecutar: Ejecutar }) {
  async function quitar() {
    if (await confirmDelete({ title: `¿Quitar ${i.code}?`, text: "Se quita de este borrador.", confirmText: "Quitar" })) {
      ejecutar(() => quitarRequisito(i.id), "Requisito quitado");
    }
  }
  return (
    <div className={`panel-actions ${s.acciones}`}>
      <button className="button button-secondary button-sm" type="button" aria-label={`Editar ${i.code}`} disabled={ocupado} onClick={onEditar}>
        <Pencil size={14} aria-hidden="true" /> Editar
      </button>
      <button className="button button-ghost button-sm" type="button" aria-label={`Quitar ${i.code}`} disabled={ocupado} onClick={quitar}>
        <Trash2 size={14} aria-hidden="true" /> Quitar
      </button>
    </div>
  );
}

type Props = { version: VersionRequisitos; puedeEnviar: boolean; ocupado: boolean; onResumen: () => void; ejecutar: Ejecutar };

/** Enviar al cliente, escribir el resumen o descartar el borrador. Solo equipo. */
export function AccionesBorrador({ version: v, puedeEnviar, ocupado, onResumen, ejecutar }: Props) {
  async function enviar() {
    const ok = await confirmAction({
      title: `¿Enviar la versión ${v.number} al cliente?`,
      text: "El cliente la verá en su portal. Después no se puede editar: los cambios irán en otra versión.",
      confirmText: "Enviar al cliente",
    });
    if (ok) ejecutar(() => enviarRequisitos(v.id), "Requisitos enviados");
  }

  async function descartar() {
    const ok = await confirmDelete({
      title: `¿Descartar el borrador de la versión ${v.number}?`,
      text: "Se pierde lo escrito en este borrador. Las versiones ya enviadas no cambian.",
      confirmText: "Descartar",
    });
    if (ok) ejecutar(() => quitarBorradorRequisitos(v.id), "Borrador descartado");
  }

  return (
    <div className={`panel-actions ${s.acciones}`}>
      {puedeEnviar ? (
        <button className="button button-success" type="button" disabled={ocupado || v.items.length === 0} onClick={enviar}>
          <Send size={14} aria-hidden="true" /> Enviar al cliente
        </button>
      ) : (
        <span className="muted-small">Cuando esté listo, un administrador lo envía al cliente.</span>
      )}
      <button className="button button-secondary" type="button" disabled={ocupado} onClick={onResumen}>
        {v.summary ? "Editar resumen" : "Añadir resumen"}
      </button>
      {puedeEnviar ? <button className="button button-ghost" type="button" disabled={ocupado} onClick={descartar}>Descartar borrador</button> : null}
    </div>
  );
}
