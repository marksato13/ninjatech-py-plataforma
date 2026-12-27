import { useState, type FormEvent } from "react";

import { Modal } from "@/components/ui/modal";

export type Campo = {
  name: string;
  label: string;
  type?: "text" | "textarea" | "select";
  required?: boolean;
  maxLength?: number;
  options?: readonly (readonly [string, string])[];
  /** Sugerencias para un campo de texto libre. */
  suggestions?: string[];
};

export type Valores = Record<string, string>;

/**
 * Formulario en diálogo para el editor (D-25). Guarda solo al confirmar; si falla,
 * lo escrito se queda con el motivo del servidor; mientras guarda no se cierra ni se envía dos veces.
 */
export function FormularioDialogo({ titulo, campos, iniciales, confirmar, onCerrar, guardar }: {
  titulo: string;
  campos: Campo[];
  iniciales: Valores;
  confirmar: string;
  onCerrar: () => void;
  guardar: (valores: Valores) => Promise<unknown>;
}) {
  const [valores, setValores] = useState<Valores>(iniciales);
  const [faltan, setFaltan] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    const vacios = campos.filter(c => c.required && !valores[c.name]?.trim()).map(c => c.name);
    setFaltan(vacios);
    if (vacios.length) return;
    setGuardando(true);
    setError(null);
    try {
      await guardar(Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, v.trim()])));
      onCerrar();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "No se pudo guardar. Inténtalo de nuevo.");
      setGuardando(false);
    }
  }

  return (
    <Modal isOpen size="simple" title={titulo} onClose={() => { if (!guardando) onCerrar(); }}>
      <form className="entity-form" onSubmit={enviar} noValidate>
        {campos.map(c => {
          const id = `campo-${c.name}`;
          const comun = {
            id, value: valores[c.name] ?? "", disabled: guardando, "aria-invalid": faltan.includes(c.name) || undefined,
            "aria-describedby": faltan.includes(c.name) ? `${id}-falta` : undefined,
          };
          const cambiar = (v: string) => setValores(prev => ({ ...prev, [c.name]: v }));
          return (
            <div className="form-field" key={c.name}>
              <label className="form-label" htmlFor={id}>{c.label}{c.required ? "" : " (opcional)"}</label>
              {c.type === "select" ? (
                <select className="input" {...comun} onChange={e => cambiar(e.target.value)}>
                  {c.required ? null : <option value="">Sin elegir</option>}
                  {c.options?.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              ) : c.type === "textarea" ? (
                <textarea className="input" rows={3} maxLength={c.maxLength} {...comun} onChange={e => cambiar(e.target.value)} />
              ) : (
                <>
                  <input className="input" maxLength={c.maxLength} list={c.suggestions ? `${id}-lista` : undefined} {...comun}
                    onChange={e => cambiar(e.target.value)} />
                  {c.suggestions ? <datalist id={`${id}-lista`}>{c.suggestions.map(s => <option key={s} value={s} />)}</datalist> : null}
                </>
              )}
              {faltan.includes(c.name) ? <small id={`${id}-falta`} className="form-error">Completa {c.label.toLowerCase()}.</small> : null}
            </div>
          );
        })}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="panel-actions justify-end">
          <button className="button button-ghost" type="button" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button className="button button-primary" type="submit" disabled={guardando}>{guardando ? "Guardando…" : confirmar}</button>
        </div>
      </form>
    </Modal>
  );
}
