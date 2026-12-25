import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { confirmAction, notifyError, notifyInfo, notifySuccess, notifyWarning } from "@/lib/alerts";
import { updateJobApplicationStatus } from "@/lib/api";
import { QK } from "@/lib/query-keys";

import styles from "./cambiar-estado.module.css";
import type { Ficha, PropsPieza } from "./ficha";
import { ESTADOS, textoEstado } from "./textos";

export function CambiarEstado({ ficha: { application }, refrescar }: PropsPieza) {
  const cache = useQueryClient();
  const [elegido, setElegido] = useState<string | null>(null);
  // El consentimiento vale para una transición concreta: si cambia el origen o el destino, se vuelve a pedir.
  const [avisoPara, setAvisoPara] = useState<string | null>(null);
  const destino = elegido ?? application.status;
  const transicion = `${application.status}/${destino}`;
  const cambia = destino !== application.status;
  const avisar = cambia && avisoPara === transicion;

  const cambio = useMutation({
    // Lo confirmado viaja con el envío: un refresco durante la espera no lo cambia.
    mutationFn: (c: { origen: string; destino: string; avisar: boolean }) =>
      updateJobApplicationStatus(application.id, c.destino, c.origen, c.avisar),
    onSuccess: async (guardada, { destino, avisar }) => {
      cache.setQueryData<Ficha>(QK.jobApplication(application.id), (f) => (f ? { ...f, application: guardada } : f));
      if (destino === "hired") {
        void cache.invalidateQueries({ queryKey: QK.users() });
        void cache.invalidateQueries({ queryKey: QK.collaborators() });
      }
      setElegido(null);
      await refrescar();
      if (guardada.notification_status === "unchanged") {
        notifyInfo("Sin cambios", "La postulación ya tenía ese estado. No se envió ningún aviso.");
      } else if (avisar && guardada.notification_status !== "sent") {
        notifyWarning("Estado actualizado", "No se confirmó el envío. Revisa el historial antes de contactar al postulante.");
      } else if (destino === "hired") {
        notifySuccess("Contratación registrada", "Su cuenta ya existe. Envíale su enlace de acceso desde Usuarios.");
      } else {
        notifySuccess("Estado actualizado", avisar ? "El servidor de correo aceptó el aviso." : "El cambio quedó registrado.");
      }
    },
    onError: async (error) => {
      await refrescar();
      void notifyError("No se pudo confirmar el cambio", error.message);
    },
    onSettled: () => setAvisoPara(null),
  });

  async function guardar() {
    if (!cambia || cambio.isPending) return;
    const efecto = destino === "hired"
      ? ` Se creará su cuenta en la plataforma con ${application.email}.`
      : application.status === "hired" ? " Su cuenta en la plataforma seguirá activa." : "";
    const confirmado = await confirmAction({
      title: "Cambiar estado",
      text: avisar
        ? `¿Mover la postulación a «${textoEstado(destino)}» y avisar a ${application.email}?${efecto} El mensaje solo informa el nuevo estado.`
        : `¿Mover la postulación a «${textoEstado(destino)}» sin enviar correo?${efecto}`,
      confirmText: avisar ? "Actualizar y avisar" : "Actualizar",
    });
    if (confirmado) cambio.mutate({ origen: application.status, destino, avisar });
  }

  return (
    <>
      <h3 className="panel-head-spaced">Cambiar estado</h3>
      <div className="entity-form">
        <select className="input" aria-label="Estado" value={destino} disabled={cambio.isPending} onChange={(event) => {
          setAvisoPara(null);
          setElegido(event.target.value);
        }}>
          {ESTADOS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {cambia ? (
          <label className={styles.notice}>
            <input type="checkbox" checked={avisar} disabled={cambio.isPending}
              onChange={(event) => setAvisoPara(event.target.checked ? transicion : null)} />
            <span>Avisar al postulante por correo
              <small>Solo se enviará el nuevo estado a {application.email}.</small>
            </span>
          </label>
        ) : null}
        <button className="button button-primary" type="button" onClick={() => void guardar()} disabled={!cambia || cambio.isPending}>
          {cambio.isPending ? "Actualizando…" : avisar ? "Actualizar y avisar" : "Actualizar estado"}
        </button>
      </div>
    </>
  );
}
