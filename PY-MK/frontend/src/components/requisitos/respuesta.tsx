import { CheckCircle2 } from "lucide-react";
import { decidirRequisitos, type VersionRequisitos, type VistaRequisitos } from "@/lib/api";
import { askReason, confirmApprove } from "@/lib/alerts";
import s from "./requisitos.module.css";

type Ejecutar = (hacer: () => Promise<VistaRequisitos>, hecho: string) => void;

/** Solo el representante del cliente, sobre la versión enviada: aprobar o pedir cambios. */
export function RespuestaCliente({ version: v, ocupado, ejecutar }: { version: VersionRequisitos; ocupado: boolean; ejecutar: Ejecutar }) {
  async function aprobar() {
    const ok = await confirmApprove({
      title: "¿Esto es lo que necesitas?",
      text: `La versión ${v.number} quedará aprobada como base del proyecto.`,
      confirmText: "Aprobar requisitos",
    });
    if (ok) ejecutar(() => decidirRequisitos(v.id, "aprobado", null), "Requisitos aprobados");
  }

  async function observar() {
    const nota = await askReason({
      title: "¿Qué hay que cambiar?",
      text: "El equipo preparará otra versión con tus cambios.",
      placeholder: "Por ejemplo: falta poder imprimir el programa del día",
      confirmText: "Enviar observación",
    });
    if (nota !== null) ejecutar(() => decidirRequisitos(v.id, "observado", nota), "Observación enviada");
  }

  return (
    <div className={`panel-actions ${s.acciones}`}>
      <button className="button button-success" type="button" disabled={ocupado} onClick={aprobar}>
        <CheckCircle2 size={14} aria-hidden="true" /> Aprobar requisitos
      </button>
      <button className="button button-secondary" type="button" disabled={ocupado} onClick={observar}>Pedir cambios</button>
    </div>
  );
}
