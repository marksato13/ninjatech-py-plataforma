import type { CandidateConnection } from "@/lib/api";
import { Modal } from "@/components/ui/modal";
import s from "./config.module.css";

type Props = {
  candidatos: CandidateConnection[] | null;
  elegidos: Set<number>;
  aplicando: boolean;
  on: { alternar: (id: number) => void; aplicar: () => void; cerrar: () => void };
};

/** Conexiones deducidas del archivo para revisar una a una antes de crearlas. */
export function ConexionesDeducidas({ candidatos, elegidos, aplicando, on }: Props) {
  return (
    <Modal isOpen={candidatos !== null} title="Conexiones deducidas del parseo" onClose={on.cerrar}
      footer={
        <button type="button" className="button button-primary" disabled={aplicando || elegidos.size === 0} onClick={on.aplicar}>
          {aplicando ? "Aplicando…" : `Crear ${elegidos.size} conexión${elegidos.size === 1 ? "" : "es"}`}
        </button>
      }>
      <p className={s.notaModal}>
        Deducidas por coincidencia de subred o next-hop de ruta estática contra los demás dispositivos de este cliente.
        No hay descubrimiento de vecinos (CDP/LLDP): revisa cada una antes de confirmar.
      </p>
      {candidatos && candidatos.length === 0 && <p>No se encontraron candidatos.</p>}
      {candidatos?.map((c) => (
        <label key={c.target_device_id} className={s.candidato}>
          <input type="checkbox" className={s.casilla} checked={elegidos.has(c.target_device_id)} onChange={() => on.alternar(c.target_device_id)} />
          <span className={s.textoCandidato}>
            <strong>{c.target_hostname}</strong><br />
            <span className={s.motivo}>{c.reason}</span>
          </span>
        </label>
      ))}
    </Modal>
  );
}
