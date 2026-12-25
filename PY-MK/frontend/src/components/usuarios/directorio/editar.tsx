import { useMutation } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/ui/modal";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { updateUser, type DashboardUser } from "@/lib/api";
import { JOB_TITLE_OPTIONS } from "@/lib/constants";
import { formatDashboardRoleLabel } from "@/lib/role-utils";

import { cambios, errorDe, fichaDe, permisos, ROLES_ASIGNABLES, useRefrescarUsuarios, type FichaUsuario, type Sesion } from "./datos";

type Borrador = { antes: FichaUsuario; ahora: FichaUsuario };

/** Sigue montado con el diálogo cerrado: cerrarlo sin querer no borra lo escrito. */
export function EditarUsuario({ usuario, sesion, onCerrar }: { usuario?: DashboardUser; sesion: Sesion; onCerrar: () => void }) {
  const refrescar = useRefrescarUsuarios();
  const [borradores, setBorradores] = useState<Record<number, Borrador>>({});
  const olvidar = (id: number) => setBorradores((b) => Object.fromEntries(Object.entries(b).filter(([clave]) => clave !== String(id))));

  const edicion = useMutation({
    mutationFn: ({ id, datos }: { id: number; datos: ReturnType<typeof cambios> }) => updateUser(id, datos),
    onSuccess: async (guardado) => {
      onCerrar();
      await refrescar();
      olvidar(guardado.id);
      notifySuccess("Usuario actualizado", guardado.full_name);
    },
    onError: (error) => void notifyError("No se pudo actualizar el usuario", error.message),
  });

  if (!usuario) return null;
  const actual = fichaDe(usuario);
  const { antes, ahora } = borradores[usuario.id] ?? { antes: actual, ahora: actual };
  const datos = cambios(antes, ahora);
  return (
    <Modal isOpen title={`Editar ${usuario.full_name}`} onClose={onCerrar}>
      <FormularioUsuario usuario={usuario} ficha={ahora} sesion={sesion} guardando={edicion.isPending}
        hayCambios={Object.keys(datos).length > 0}
        onCambio={(cambio) => setBorradores((b) => ({ ...b, [usuario.id]: { antes, ahora: { ...ahora, ...cambio } } }))}
        onDescartar={() => olvidar(usuario.id)}
        onGuardar={() => edicion.mutate({ id: usuario.id, datos })} />
    </Modal>
  );
}

type FormularioProps = {
  usuario: DashboardUser;
  ficha: FichaUsuario;
  sesion: Sesion;
  guardando: boolean;
  hayCambios: boolean;
  onCambio: (cambio: Partial<FichaUsuario>) => void;
  onDescartar: () => void;
  onGuardar: () => void;
};

export function FormularioUsuario({ usuario, ficha, sesion, guardando, hayCambios, onCambio, onDescartar, onGuardar }: FormularioProps) {
  const puede = permisos(sesion, usuario);
  const error = errorDe(ficha);
  return (
    <form className="entity-form" onSubmit={(event) => { event.preventDefault(); if (hayCambios && !error && !guardando) onGuardar(); }}>
      <label className="form-field">
        Nombre completo
        <input name="nombre" required maxLength={150} value={ficha.nombre} onChange={(event) => onCambio({ nombre: event.target.value })} />
      </label>
      <label className="form-field">
        Cargo (opcional)
        <select name="cargo" value={ficha.cargo} onChange={(event) => onCambio({ cargo: event.target.value })}>
          <option value="">Sin cargo</option>
          {JOB_TITLE_OPTIONS.map((cargo) => <option key={cargo} value={cargo}>{cargo}</option>)}
        </select>
      </label>
      {ficha.cargo === "Otro" ? (
        <label className="form-field">
          Especifica el cargo
          <input name="otroCargo" required maxLength={120} value={ficha.otroCargo} onChange={(event) => onCambio({ otroCargo: event.target.value })} />
        </label>
      ) : null}
      {puede.cambiarRol ? (
        <label className="form-field">
          Rol
          <select name="rol" value={ficha.rol} onChange={(event) => onCambio({ rol: event.target.value })}>
            {/* Un aliado conserva su rol mientras no se elija otro. */}
            {fichaDe(usuario).rol ? null : <option value="">Mantener {formatDashboardRoleLabel(usuario.role_code)}</option>}
            {ROLES_ASIGNABLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <span className="form-hint">Al cambiarlo se cierran sus sesiones.</span>
        </label>
      ) : null}
      <label className="checkbox-row">
        <input name="activo" type="checkbox" checked={ficha.activo} disabled={!puede.desactivar}
          onChange={(event) => onCambio({ activo: event.target.checked })} />
        Puede iniciar sesión
      </label>
      {puede.propia ? <p className="muted-small">No puedes desactivar tu propia cuenta.</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      <div className="panel-actions">
        <button className="button button-primary" type="submit" disabled={guardando || !hayCambios || Boolean(error)}>
          {guardando ? "Guardando…" : "Guardar cambios"}
        </button>
        {hayCambios ? (
          <button className="button button-ghost" type="button" disabled={guardando} onClick={onDescartar}>Descartar cambios</button>
        ) : null}
        <a className="button button-ghost" href={`/dashboard/audit?entity_type=users&entity_id=${usuario.id}`} target="_blank" rel="noreferrer">
          Ver auditoría <ExternalLink size={16} aria-hidden="true" />
        </a>
      </div>
    </form>
  );
}
