import { Trash2 } from "lucide-react";

import { DropdownMenu } from "@/components/ui/dropdown-menu";

import d from "./directorio.module.css";
import type { PersonaDirectorio } from "./ficha";

export type AccionesDirectorio = {
  canDelete: boolean;
  onView: (id: number) => void;
  onEdit: (id: number) => void;
  onDelete: (id: number) => void;
};

export function VerPerfil({ persona: { profile, name }, enlace, onView }: { persona: PersonaDirectorio; enlace?: boolean; onView: AccionesDirectorio["onView"] }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Ver perfil completo de ${name}, ficha ${profile.id}`}
      className={enlace ? d.viewProfile : "button button-primary"}
      onClick={() => onView(profile.id)}
    >
      Ver perfil
    </button>
  );
}

export function EditarYEliminar({ persona: { profile, name, canEdit }, small, acciones }: { persona: PersonaDirectorio; small?: boolean; acciones: AccionesDirectorio }) {
  return (
    <>
      {canEdit && (
        <button className={`button button-secondary ${small ? "button-sm" : ""}`} type="button" onClick={() => acciones.onEdit(profile.id)}>Editar</button>
      )}
      {acciones.canDelete && (
        <DropdownMenu label={"Acciones de " + name}>
          <button type="button" className="danger-action" onClick={() => acciones.onDelete(profile.id)}>
            <Trash2 size={16} aria-hidden="true" />Eliminar
          </button>
        </DropdownMenu>
      )}
    </>
  );
}
