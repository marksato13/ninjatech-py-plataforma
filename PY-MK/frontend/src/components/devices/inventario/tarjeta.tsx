import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { fechaHora } from "@/components/portal/etiquetas";
import { ConMarca } from "@/components/ui/marca-icono";
import { Modal } from "@/components/ui/modal";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { retireDevice, updateDevice, type DeviceItem } from "@/lib/api";
import { getDeviceStatusLabel } from "@/lib/labels";

import { cambios, fichaDe, TELEMETRIA, useRefrescarEquipos, type FichaEquipo, type Referencias } from "./datos";
import { FormularioEquipo } from "./formulario";
import styles from "./inventario.module.css";
import { claseEstado, CLASIFICACIONES, CRITICIDADES, dia, estaDeBaja, texto } from "./textos";

type Props = {
  equipo: DeviceItem;
  referencias: Referencias;
  usuarioId?: number;
  esAdmin: boolean;
  puedeRetirar: boolean;
};

export function TarjetaEquipo({ equipo, referencias, usuarioId, esAdmin, puedeRetirar }: Props) {
  const refrescar = useRefrescarEquipos();
  const responsable = equipo.responsible_user_id;
  const datos: [string, React.ReactNode][] = [
    ["Cliente", referencias.clienteDe(equipo)?.company_name ?? "Sin cliente"],
    ["Sede", referencias.sedeDe(equipo)?.name],
    ["Consola", TELEMETRIA ? referencias.consolaDe(equipo)?.name : null],
    ["Fabricante", equipo.vendor ? (
      <ConMarca nombre={[equipo.vendor, equipo.model].filter(Boolean).join(" · ")} marca={equipo.vendor} size={14} />
    ) : equipo.model],
    ["Responsable", !responsable ? null : responsable === usuarioId ? "Tú"
      : referencias.personas.find((u) => u.id === responsable)?.full_name ?? "Otra persona del equipo"],
    ["Garantía hasta", equipo.warranty_expires_at
      ? <time dateTime={equipo.warranty_expires_at}>{dia(equipo.warranty_expires_at)}</time> : null],
    ["Última vista", equipo.last_seen_at ? fechaHora(equipo.last_seen_at) : null],
  ];

  const retiro = useMutation({
    mutationFn: () => retireDevice(equipo.id),
    onSuccess: async () => {
      await refrescar();
      notifySuccess("Equipo retirado", equipo.hostname);
    },
    onError: (error) => void notifyError("No se pudo retirar", error.message),
  });

  async function retirar() {
    if (retiro.isPending) return;
    const seguro = await confirmDelete({
      title: `¿Retirar «${equipo.hostname}»?`,
      text: "Deja de generar avisos. No se borra: administración puede reactivarlo al editarlo.",
      confirmText: "Retirar",
    });
    if (seguro) retiro.mutate();
  }

  return (
    <article className="card">
      <div className="card-header">
        <div className="card-title">
          <strong>{equipo.hostname}</strong>
          <span className="card-subtitle">{equipo.ip_address || "Sin IP"}</span>
        </div>
        <span className={`badge ${claseEstado(equipo.status)}`}>{getDeviceStatusLabel(equipo.status)}</span>
      </div>
      {equipo.criticality || equipo.data_classification ? (
        <div className="card-tags">
          {equipo.criticality ? (
            <span className={styles.etiqueta} data-nivel={equipo.criticality}>Criticidad: {texto(CRITICIDADES, equipo.criticality)}</span>
          ) : null}
          {equipo.data_classification ? (
            <span className={styles.etiqueta}>Datos: {texto(CLASIFICACIONES, equipo.data_classification)}</span>
          ) : null}
        </div>
      ) : null}
      <div className="card-meta">
        {datos.filter(([, valor]) => valor).map(([nombre, valor]) => (
          <div key={nombre}><span className="card-label">{nombre}</span><span>{valor}</span></div>
        ))}
      </div>
      <div className="card-actions">
        <EditarEquipo equipo={equipo} referencias={referencias} esAdmin={esAdmin} />
        {puedeRetirar && !estaDeBaja(equipo.status) ? (
          <button className="button button-danger button-sm" type="button" disabled={retiro.isPending}
            aria-label={`Retirar ${equipo.hostname}`} onClick={() => void retirar()}>
            {retiro.isPending ? "Retirando…" : "Retirar"}
          </button>
        ) : null}
      </div>
    </article>
  );
}

function EditarEquipo({ equipo, referencias, esAdmin }: Pick<Props, "equipo" | "referencias" | "esAdmin">) {
  const refrescar = useRefrescarEquipos();
  const [abierto, setAbierto] = useState(false);
  const [borrador, setBorrador] = useState<{ antes: FichaEquipo; ahora: FichaEquipo } | null>(null);
  const actual = fichaDe(equipo);
  const { antes, ahora } = borrador ?? { antes: actual, ahora: actual };
  const pendientes = cambios(antes, ahora);
  const hayCambios = Object.keys(pendientes).length > 0;

  const edicion = useMutation({
    mutationFn: (datos: ReturnType<typeof cambios>) => updateDevice(equipo.id, datos),
    onSuccess: async () => {
      setAbierto(false);
      await refrescar();
      setBorrador(null);
      notifySuccess("Equipo actualizado", ahora.hostname);
    },
    onError: (error) => void notifyError("No se pudo actualizar", error.message),
  });

  return (
    <>
      <button className="button button-secondary button-sm" type="button" aria-haspopup="dialog"
        aria-label={`Editar ${equipo.hostname}`} onClick={() => setAbierto(true)}>
        {hayCambios ? "Seguir editando" : "Editar"}
      </button>
      <Modal isOpen={abierto} title={`Editar ${equipo.hostname}`} onClose={() => setAbierto(false)}
        footer={hayCambios ? (
          <button className="button button-ghost" type="button" disabled={edicion.isPending} onClick={() => setBorrador(null)}>
            Descartar cambios
          </button>
        ) : undefined}>
        <FormularioEquipo ficha={ahora} original={antes} referencias={referencias} esAdmin={esAdmin}
          guardando={edicion.isPending} puedeGuardar={hayCambios && Boolean(ahora.hostname.trim())} boton="Guardar cambios"
          onCambio={(campo, valor) => setBorrador((b) => {
            const base = b ?? { antes: actual, ahora: actual };
            return { antes: base.antes, ahora: { ...base.ahora, [campo]: valor } };
          })}
          onGuardar={() => edicion.mutate(pendientes)} />
      </Modal>
    </>
  );
}
