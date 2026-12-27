import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { fechaHora } from "@/components/portal/etiquetas";
import { Modal } from "@/components/ui/modal";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { assignJobApplicationReviewer, getUsers, removeJobApplicationReviewer, type ApplicationAssignmentItem } from "@/lib/api";
import { QK } from "@/lib/query-keys";

import type { PropsPieza } from "./ficha";
import { ROLES_REVISOR, textoPersona, textoRol } from "./textos";

export function Revisores({ ficha, refrescar, puedeAsignar }: PropsPieza & { puedeAsignar: boolean }) {
  const { assignments } = ficha;
  return (
    <>
      <div className="panel-head-spaced flex flex-wrap items-center justify-between gap-3">
        <h3>Revisores asignados</h3>
        {puedeAsignar ? <AsignarRevisor ficha={ficha} refrescar={refrescar} /> : null}
      </div>
      {assignments.length === 0 ? (
        <div className="empty-state">No hay revisores asignados.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head">
            <span>Revisor</span><span>Rol</span><span>Asignado</span>{puedeAsignar ? <span>Acciones</span> : null}
          </div>
          {assignments.map((a) => (
            <div className="table-row" key={a.id}>
              <span>{textoPersona(a.reviewer_name, a.reviewer_user_id)}</span>
              <span>{textoRol(a.role)}</span>
              <span>{fechaHora(a.assigned_at)}</span>
              {puedeAsignar ? <span><QuitarRevisor applicationId={ficha.application.id} asignacion={a} refrescar={refrescar} /></span> : null}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function AsignarRevisor({ ficha: { application, assignments }, refrescar }: PropsPieza) {
  const [abierto, setAbierto] = useState(false);
  const [persona, setPersona] = useState("");
  const [rol, setRol] = useState("reviewer");
  const usuarios = useQuery({ queryKey: QK.users(), queryFn: getUsers, enabled: abierto });
  const opciones = (usuarios.data ?? []).filter((u) => u.role_code !== "client" && u.is_active);
  const rolActual = new Map(assignments.map((a) => [a.reviewer_user_id, a.role]));
  const elegida = Number(persona);
  const yaAsignada = rolActual.has(elegida);
  const sinCambio = yaAsignada && rolActual.get(elegida) === rol;

  const asignar = useMutation({
    mutationFn: () => assignJobApplicationReviewer(application.id, { reviewer_user_id: elegida, role: rol }),
    onSuccess: async () => {
      await refrescar();
      setAbierto(false);
      setPersona("");
      setRol("reviewer");
      notifySuccess(yaAsignada ? "Rol actualizado" : "Revisor asignado", "Quedó en el historial.");
    },
    onError: (error) => void notifyError("No se pudo asignar", error.message),
  });

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (elegida && !sinCambio && !asignar.isPending) asignar.mutate();
  }

  return (
    <>
      <button className="button button-secondary" type="button" aria-haspopup="dialog" onClick={() => setAbierto(true)}>
        Asignar revisor
      </button>
      <Modal isOpen={abierto} title="Asignar revisor" onClose={() => setAbierto(false)}>
        {usuarios.isPending ? <LoadingState>Cargando personas…</LoadingState> : null}
        {usuarios.isError && !usuarios.data ? (
          <ErrorState onRetry={() => void usuarios.refetch()} retrying={usuarios.isFetching}>{usuarios.error.message}</ErrorState>
        ) : null}
        {usuarios.data ? (
          <form className="entity-form" onSubmit={guardar}>
            <label className="form-field">
              Persona
              <select className="input" required value={persona} onChange={(event) => setPersona(event.target.value)}>
                <option value="">Elige una persona</option>
                {opciones.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}{rolActual.has(u.id) ? ` (ya es ${textoRol(rolActual.get(u.id)).toLowerCase()})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              Rol
              <select className="input" value={rol} onChange={(event) => setRol(event.target.value)}>
                {ROLES_REVISOR.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <button className="button button-primary" type="submit" disabled={!elegida || sinCambio || asignar.isPending}>
              {asignar.isPending ? "Guardando…" : yaAsignada ? "Cambiar rol" : "Asignar"}
            </button>
          </form>
        ) : null}
      </Modal>
    </>
  );
}

/** D-26: quitar no es borrar. Se retira el acceso; lo que escribió se queda y la retirada va al historial. */
function QuitarRevisor({ applicationId, asignacion, refrescar }: {
  applicationId: number;
  asignacion: ApplicationAssignmentItem;
  refrescar: PropsPieza["refrescar"];
}) {
  const nombre = textoPersona(asignacion.reviewer_name, asignacion.reviewer_user_id);
  const quitar = useMutation({
    mutationFn: () => removeJobApplicationReviewer(applicationId, asignacion.reviewer_user_id),
    onSuccess: async () => {
      await refrescar();
      notifySuccess("Revisor quitado", "Sus notas y evaluaciones se conservan.");
    },
    onError: (error) => void notifyError("No se pudo quitar", error.message),
  });

  async function pedir() {
    const ok = await confirmDelete({
      title: `¿Quitar a ${nombre} como revisor?`,
      text: "Pierde el acceso a esta postulación. Sus notas y evaluaciones se conservan, y la retirada queda en el historial.",
      confirmText: "Quitar revisor",
    });
    if (ok) quitar.mutate();
  }

  return (
    <button className="button button-ghost button-sm" type="button" disabled={quitar.isPending}
      aria-label={`Quitar a ${nombre} como revisor`} onClick={() => void pedir()}>
      {quitar.isPending ? "Quitando…" : "Quitar"}
    </button>
  );
}
