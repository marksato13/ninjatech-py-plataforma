import type { FormEvent } from "react";

import { getDeviceStatusLabel } from "@/lib/labels";

import { puedeResponder, TELEMETRIA, type Campo, type FichaEquipo, type Referencias } from "./datos";
import styles from "./inventario.module.css";
import { CLASIFICACIONES, CRITICIDADES, ESTADOS_EDITABLES, estaDeBaja, TIPOS } from "./textos";

type Opcion = [valor: string, nombre: string];

type Props = {
  ficha: FichaEquipo;
  /** Lo guardado: un valor antiguo sigue en su lista aunque ya no se ofrezca. */
  original: FichaEquipo;
  referencias: Referencias;
  esAdmin: boolean;
  guardando: boolean;
  puedeGuardar: boolean;
  boton: string;
  onCambio: (campo: Campo, valor: string) => void;
  onGuardar: () => void;
};

export function FormularioEquipo({ ficha, original, referencias, esAdmin, guardando, puedeGuardar, boton, onCambio, onGuardar }: Props) {
  function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (puedeGuardar && !guardando) onGuardar();
  }

  const escribir = (campo: Campo, nombre: string, maximo: number, obligatorio = false) => (
    <label className="form-field">
      {nombre}
      <input className="input" name={campo} value={ficha[campo]} maxLength={maximo} required={obligatorio}
        onChange={(event) => onCambio(campo, event.target.value)} />
    </label>
  );

  const elegir = (campo: Campo, nombre: string, vacio: string | null, opciones: Opcion[], bloqueado = false) => {
    const actual = original[campo];
    const falta = actual && !opciones.some(([valor]) => valor === actual);
    return (
      <label className="form-field">
        {nombre}
        <select className="input" name={campo} value={ficha[campo]} disabled={bloqueado}
          onChange={(event) => onCambio(campo, event.target.value)}>
          {vacio !== null ? <option value="">{vacio}</option> : null}
          {falta ? <option value={actual}>{campo === "status" ? getDeviceStatusLabel(actual) : `${actual} (valor antiguo)`}</option> : null}
          {opciones.map(([valor, etiqueta]) => <option key={valor} value={valor}>{etiqueta}</option>)}
        </select>
      </label>
    );
  };

  const lista = (opciones: Record<string, string>) => Object.entries(opciones);
  const personas = referencias.personas
    .filter((u) => puedeResponder(u) || String(u.id) === original.responsible_user_id)
    .map((u): Opcion => [String(u.id), puedeResponder(u) ? u.full_name : `${u.full_name} (cuenta inactiva)`]);
  const bajaAjena = !esAdmin && estaDeBaja(original.status);

  return (
    <form className="entity-form" onSubmit={enviar}>
      {escribir("hostname", "Nombre del equipo", 150, true)}
      <Sede ficha={ficha} original={original} referencias={referencias} esAdmin={esAdmin} onCambio={onCambio} />
      <div className={styles.pareja}>
        {elegir("device_type", "Tipo", "Sin indicar", lista(TIPOS))}
        {elegir("status", "Estado", null, ESTADOS_EDITABLES.map((e) => [e, getDeviceStatusLabel(e)]), bajaAjena)}
        {escribir("vendor", "Fabricante", 80)}
        {escribir("model", "Modelo", 80)}
        {escribir("ip_address", "Dirección IP", 64)}
        {escribir("serial_number", "Número de serie", 100)}
      </div>
      {bajaAjena ? <p className="form-status">Solo administración puede reactivar un equipo dado de baja.</p> : null}
      {TELEMETRIA ? elegir("integration_id", "Consola", "Sin consola",
        referencias.consolas.map((c) => [String(c.id), c.name])) : null}

      <fieldset className={styles.grupo}>
        <legend>Gestión de activos (ISO 27001 A.8)</legend>
        <div className={styles.pareja}>
          {elegir("criticality", "Criticidad", "Sin clasificar", lista(CRITICIDADES))}
          {elegir("data_classification", "Clasificación de datos", "Sin clasificar", lista(CLASIFICACIONES))}
          {escribir("asset_tag", "Etiqueta de activo", 100)}
          {escribir("device_owner", "Propietario", 160)}
          {esAdmin ? elegir("responsible_user_id", "Responsable del activo", "Sin responsable", personas) : null}
          <div>
            <label className="form-field">
              Último día de garantía
              <input className="input" type="date" name="warranty_expires_at" max="9999-12-31" value={ficha.warranty_expires_at}
                onChange={(event) => onCambio("warranty_expires_at", event.target.value)} />
            </label>
            {ficha.warranty_expires_at ? (
              <button type="button" className="button button-ghost button-sm" onClick={() => onCambio("warranty_expires_at", "")}>
                Quitar fecha
              </button>
            ) : null}
          </div>
        </div>
      </fieldset>
      <button className="button button-primary" type="submit" disabled={!puedeGuardar || guardando}>
        {guardando ? "Guardando…" : boton}
      </button>
    </form>
  );
}

function Sede({ ficha, original, referencias, esAdmin, onCambio }: Pick<Props, "ficha" | "original" | "referencias" | "esAdmin" | "onCambio">) {
  const conSedes = referencias.clientes.map((cliente) => ({
    cliente,
    sedes: referencias.sedes.filter((s) => s.client_id === cliente.id && (s.status !== "inactive" || String(s.id) === original.site_id)),
  })).filter((g) => g.sedes.length > 0);
  const suelto = !ficha.site_id && !ficha.integration_id;
  return (
    <label className="form-field">
      Cliente y sede
      <select className="input" name="site_id" value={ficha.site_id} aria-describedby="ayuda-sede"
        onChange={(event) => onCambio("site_id", event.target.value)}>
        <option value="" disabled={!esAdmin && !ficha.integration_id}>Sin sede</option>
        {conSedes.map(({ cliente, sedes }) => (
          <optgroup key={cliente.id} label={cliente.company_name}>
            {sedes.map((s) => <option key={s.id} value={s.id}>{s.name} · {cliente.company_name}</option>)}
          </optgroup>
        ))}
      </select>
      <small id="ayuda-sede" className={styles.ayuda}>
        {suelto ? "Sin sede, el equipo no aparece en el inventario de ningún cliente." : "El cliente verá este equipo en su inventario."}
        {" "}Las sedes se crean en la ficha del cliente.
      </small>
    </label>
  );
}
