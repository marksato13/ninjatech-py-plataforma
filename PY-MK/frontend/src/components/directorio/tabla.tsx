import { Trash2 } from "lucide-react";

import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { ConMarca } from "@/components/ui/marca-icono";
import type { useBulkSelection } from "@/lib/hooks/use-bulk-selection";

import { type AccionesDirectorio, EditarYEliminar, VerPerfil } from "./acciones";
import d from "./directorio.module.css";
import { Disponibilidad } from "./disponibilidad";
import type { PersonaDirectorio } from "./ficha";
import { FotoFicha } from "./foto-ficha";

export function TablaDirectorio({ personas, acciones, bulk, onBulkDelete }: {
  personas: PersonaDirectorio[];
  acciones: AccionesDirectorio;
  bulk: ReturnType<typeof useBulkSelection<number>>;
  onBulkDelete: () => void;
}) {
  return (
    <article className="panel">
      {acciones.canDelete && (
        <BulkActionBar
          count={bulk.count}
          itemLabel="carnalito"
          onClear={bulk.clear}
          actions={[{ label: "Eliminar", variant: "danger", icon: <Trash2 size={14} aria-hidden="true" />, onClick: onBulkDelete }]}
        />
      )}
      <div className={`table-like ${d.tabla}`}>
        <div className="table-row table-head !grid-cols-[24px_32px_minmax(0,1fr)_140px_100px_120px_100px_170px] max-[1100px]:!hidden">
          {acciones.canDelete ? (
            <input type="checkbox" checked={bulk.allSelected} onChange={bulk.toggleAll} aria-label="Seleccionar todos los carnalitos" />
          ) : <span />}
          <span></span>
          <span>Carnalito</span>
          <span>Cargo</span>
          <span>Seniority</span>
          <span>Skills</span>
          <span>Disponib.</span>
          <span>Acciones</span>
        </div>
        {personas.map((persona) => {
          const { profile, user, name, skills } = persona;
          return (
            <div className="table-row items-center [overflow-wrap:anywhere] !grid-cols-[24px_32px_minmax(0,1fr)_140px_100px_120px_100px_170px] max-[1100px]:!grid-cols-[24px_32px_minmax(0,1fr)] max-[1100px]:[&>:nth-child(n+4)]:!col-start-3" key={profile.id}>
              {acciones.canDelete ? (
                <input type="checkbox" checked={bulk.isSelected(profile.id)} onChange={() => bulk.toggle(profile.id)} aria-label={`Seleccionar ${name}`} />
              ) : <span />}
              <FotoFicha name={name} size="sm" photo={profile.photo_url} />
              <div>
                <div className={d.nombre}>{name}</div>
                <div className={d.correo}>{user?.email}</div>
                <VerPerfil persona={persona} enlace onView={acciones.onView} />
              </div>
              <span className={d.cargo}>{profile.position_title || "—"}</span>
              <span className="muted-small">{profile.seniority || "—"}</span>
              <span className={d.skills}>
                {skills.slice(0, 2).map((sk) => <span className="tag max-w-full whitespace-normal" key={sk}><ConMarca nombre={sk} size={11} /></span>)}
                {skills.length > 2 && <small>+{skills.length - 2}</small>}
              </span>
              <Disponibilidad status={profile.availability_status} />
              <span className="panel-actions"><EditarYEliminar persona={persona} small acciones={acciones} /></span>
            </div>
          );
        })}
      </div>
    </article>
  );
}
