import { useState, type FormEvent } from "react";

import { Modal } from "@/components/ui/modal";
import { notifySuccess } from "@/lib/alerts";

export type CampoAlta = {
  name: string;
  label: string;
  /** Igual al límite de la columna en el servidor. */
  maxLength?: number;
  required?: boolean;
  type?: "text" | "email" | "tel" | "checkbox";
  hint?: string;
};

type Valores = Record<string, string | boolean>;
/** Lo que se envía: los textos vacíos van como `null`. */
export type Enviado = Record<string, string | boolean | null>;

const iniciales = (campos: CampoAlta[]): Valores =>
  Object.fromEntries(campos.map(c => [c.name, c.type === "checkbox" ? false : ""]));

/**
 * D-27: alta de una sede o un contacto. Nada se guarda hasta confirmar: cerrar
 * o cancelar no crea ningún registro. Si el guardado falla, lo escrito se queda
 * en el formulario con el motivo, y mientras guarda no se envía dos veces.
 */
export function FormularioAlta({ abierto, titulo, campos, confirmar, exito, onCerrar, crear }: {
  abierto: boolean;
  titulo: string;
  campos: CampoAlta[];
  confirmar: string;
  exito: string;
  onCerrar: () => void;
  crear: (valores: Enviado) => Promise<unknown>;
}) {
  const [ocupado, setOcupado] = useState(false);
  // Mientras guarda, el diálogo no se cierra: el registro podría crearse igual y no verse.
  const cerrar = () => { if (!ocupado) onCerrar(); };
  return (
    <Modal isOpen={abierto} size="simple" title={titulo} onClose={cerrar}>
      {/* Se monta de nuevo en cada apertura: un alta cancelada no deja restos en la siguiente. */}
      {abierto ? <Formulario campos={campos} confirmar={confirmar} exito={exito} onCerrar={onCerrar} crear={crear}
        onOcupado={setOcupado} /> : null}
    </Modal>
  );
}

export function Formulario({ campos, confirmar, exito, onCerrar, crear, onOcupado }: {
  onOcupado: (ocupado: boolean) => void;
  campos: CampoAlta[];
  confirmar: string;
  exito: string;
  onCerrar: () => void;
  crear: (valores: Enviado) => Promise<unknown>;
}) {
  const [valores, setValores] = useState<Valores>(() => iniciales(campos));
  const [faltan, setFaltan] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    const vacios = campos.filter(c => c.required && !String(valores[c.name]).trim()).map(c => c.name);
    setFaltan(vacios);
    if (vacios.length) return;
    setGuardando(true);
    onOcupado(true);
    setError(null);
    try {
      const limpio = Object.fromEntries(Object.entries(valores).map(([k, v]) =>
        [k, typeof v === "string" ? v.trim() || null : v]));
      await crear(limpio);
      onOcupado(false);
      notifySuccess(exito);
      onCerrar();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "No se pudo guardar. Revisa los datos e inténtalo de nuevo.");
      setGuardando(false);
      onOcupado(false);
    }
  }

  return (
    <form className="grid gap-3" onSubmit={enviar} noValidate>
      {campos.map(c => c.type === "checkbox" ? (
        <label key={c.name} className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={Boolean(valores[c.name])} disabled={guardando}
            onChange={e => setValores({ ...valores, [c.name]: e.target.checked })} />
          <span>{c.label}</span>
          {c.hint ? <small className="muted-small">{c.hint}</small> : null}
        </label>
      ) : (
        <label key={c.name} className="grid gap-1">
          <span>{c.label}{c.required ? "" : " (opcional)"}</span>
          <input type={c.type ?? "text"} value={String(valores[c.name])} maxLength={c.maxLength} disabled={guardando}
            aria-invalid={faltan.includes(c.name) || undefined} aria-describedby={faltan.includes(c.name) ? `${c.name}-falta` : undefined}
            onChange={e => setValores({ ...valores, [c.name]: e.target.value })} />
          {faltan.includes(c.name) ? <small id={`${c.name}-falta`} className="form-error">Escribe {c.label.toLowerCase()}.</small> : null}
        </label>
      ))}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="panel-actions justify-end">
        <button className="button button-ghost" type="button" onClick={onCerrar} disabled={guardando}>Cancelar</button>
        <button className="button button-primary" type="submit" disabled={guardando}>{guardando ? "Guardando…" : confirmar}</button>
      </div>
    </form>
  );
}
