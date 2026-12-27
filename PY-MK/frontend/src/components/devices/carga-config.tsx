import { useRef } from "react";
import { UploadCloud } from "lucide-react";
import type { DeviceItem } from "@/lib/api";
import s from "./config.module.css";

type Props = {
  dispositivos: DeviceItem[];
  dispositivo: string;
  onDispositivo: (id: string) => void;
  archivo: string;
  onArchivo: (archivo: File) => void;
};

/** Elegir el dispositivo y el archivo. Nada sale del navegador al elegirlo. */
export function CargaConfiguracion({ dispositivos, dispositivo, onDispositivo, archivo, onArchivo }: Props) {
  const entrada = useRef<HTMLInputElement>(null);
  return (
    <article className="panel filters-panel">
      <p className="eyebrow">Leer configuración</p>
      <p className={s.ayuda}>
        Sube un <code>running-config</code> de Cisco IOS. Se lee en tu navegador: el archivo no se envía al servidor salvo que decidas guardarlo abajo.
      </p>
      <div className={s.carga}>
        <label className={`form-field ${s.dispositivo}`}>Dispositivo asociado (opcional para solo visualizar)
          <select value={dispositivo} onChange={(e) => onDispositivo(e.target.value)}>
            <option value="">Sin dispositivo: solo mirar</option>
            {dispositivos.map((d) => <option key={d.id} value={d.id}>{d.hostname}</option>)}
          </select>
        </label>
        <input aria-label="Archivo de configuración" ref={entrada} type="file" accept=".txt,.cfg,.conf" className={s.oculto}
          onChange={(e) => { const file = e.target.files?.[0]; if (file) onArchivo(file); e.target.value = ""; }} />
        <button type="button" className="button button-secondary" onClick={() => entrada.current?.click()}>
          <UploadCloud size={16} aria-hidden /> {archivo || "Elegir archivo"}
        </button>
      </div>
    </article>
  );
}
