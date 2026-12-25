import type { DeviceItem } from "@/lib/api";
import { getDeviceStatusLabel } from "@/lib/labels";

import { TELEMETRIA, type Referencias } from "./datos";
import styles from "./inventario.module.css";
import { CRITICIDADES, ESTADOS_EDITABLES, texto, tipoDe, TIPOS } from "./textos";

export const SIN_FILTROS = { cliente: "", consola: "", estado: "", tipo: "", criticidad: "", buscar: "" };
export type FiltrosEquipos = typeof SIN_FILTROS;

export function filtrar(equipos: DeviceItem[], f: FiltrosEquipos): DeviceItem[] {
  const buscado = f.buscar.trim().toLocaleLowerCase("es");
  return equipos.filter((e) => (!f.tipo || tipoDe(e) === f.tipo)
    && (!f.estado || e.status === f.estado)
    && (!f.criticidad || e.criticality === f.criticidad)
    && (!buscado || [e.hostname, e.ip_address, e.serial_number, e.asset_tag, e.vendor, e.model]
      .some((v) => v?.toLocaleLowerCase("es").includes(buscado))));
}

type Props = {
  equipos: DeviceItem[];
  filtros: FiltrosEquipos;
  referencias: Referencias;
  onCambio: (cambio: Partial<FiltrosEquipos>) => void;
};

export function Filtros({ equipos, filtros, referencias, onCambio }: Props) {
  const cuenta = (campo: (e: DeviceItem) => string | null | undefined) => {
    const total = new Map<string, number>();
    for (const e of equipos) total.set(campo(e) || "", (total.get(campo(e) || "") ?? 0) + 1);
    return total;
  };
  const porTipo = cuenta(tipoDe);
  const porCriticidad = cuenta((e) => e.criticality);
  // Los estados que escriben los conectores aparecen cuando algún equipo los tiene.
  const estados = [...new Set([...ESTADOS_EDITABLES, ...equipos.map((e) => e.status), filtros.estado].filter(Boolean))];
  const consolas = referencias.consolas.filter((c) => !filtros.cliente || c.client_id === Number(filtros.cliente));

  const pastilla = (campo: "tipo" | "criticidad", valor: string, nombre: string, total: number) => (
    <button key={valor} type="button" className={styles.pastilla} aria-pressed={filtros[campo] === valor}
      onClick={() => onCambio({ [campo]: filtros[campo] === valor ? "" : valor })}>
      {nombre} ({total})
    </button>
  );

  return (
    <article className="panel filters-panel">
      <div className={styles.filtros}>
        <label className="form-field">
          Buscar
          <input className="input" type="search" placeholder="Nombre, IP, serie o modelo" value={filtros.buscar}
            onChange={(event) => onCambio({ buscar: event.target.value })} />
        </label>
        <label className="form-field">
          Cliente
          <select className="input" value={filtros.cliente} onChange={(event) => onCambio({ cliente: event.target.value, consola: "" })}>
            <option value="">Todos los clientes</option>
            {referencias.clientes.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
        </label>
        {TELEMETRIA ? (
          <label className="form-field">
            Consola
            <select className="input" value={filtros.consola} onChange={(event) => onCambio({ consola: event.target.value })}>
              <option value="">Todas las consolas</option>
              {consolas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        ) : null}
        <label className="form-field">
          Estado
          <select className="input" value={filtros.estado} onChange={(event) => onCambio({ estado: event.target.value })}>
            <option value="">Todos los estados</option>
            {estados.map((e) => <option key={e} value={e}>{getDeviceStatusLabel(e)}</option>)}
          </select>
        </label>
      </div>
      <div className={styles.pastillas} role="group" aria-label="Tipo de equipo">
        <span className="muted-small">Tipo</span>
        {pastilla("tipo", "", "Todos", equipos.length)}
        {[...porTipo].sort(([a], [b]) => orden(a) - orden(b)).map(([t, n]) => pastilla("tipo", t, texto(TIPOS, t), n))}
      </div>
      <div className={styles.pastillas} role="group" aria-label="Criticidad">
        <span className="muted-small">Criticidad</span>
        {pastilla("criticidad", "", "Todas", equipos.length)}
        {Object.entries(CRITICIDADES).map(([c, nombre]) => pastilla("criticidad", c, nombre, porCriticidad.get(c) ?? 0))}
        {porCriticidad.get("") ? <span className="muted-small">{porCriticidad.get("")} sin clasificar</span> : null}
      </div>
    </article>
  );
}

/** Los tipos conocidos, en su orden; los demás, al final. */
export function orden(tipo: string): number {
  const i = Object.keys(TIPOS).indexOf(tipo);
  return i < 0 ? Object.keys(TIPOS).length : i;
}
