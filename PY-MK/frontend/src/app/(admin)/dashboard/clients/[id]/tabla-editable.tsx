import { useState, type ReactNode } from "react";

import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";

import type { EditableRows } from "./use-editable-rows";

type Texts = { title: string; empty: string; failed: string; saved: string; saveFailed: string; addFailed: string; confirm: string; confirmText: string };

/** Tabla en la que cada fila se edita, guarda y elimina por separado. */
export function TablaEditable<T extends { id: number }>({ rows, columns, texts, canEdit, addLabel, addDisabled, options, failed, create, onAdd, save, remove, onChanged, rowName }: {
  rows: EditableRows<T>;
  columns: { label: string; field?: keyof T & string; type?: "date" | "checkbox"; maxLength?: number; render?: (row: T) => ReactNode }[];
  texts: Texts;
  canEdit: boolean;
  /** Botón único de alta. Si hay varias cosas que añadir, `options` pone uno por cada una. */
  addLabel?: string;
  addDisabled?: boolean;
  options?: { id: number; label: string }[];
  failed: boolean;
  /** Alta inmediata. Si hay `onAdd`, el botón de alta abre el formulario y no crea nada por sí solo. */
  create?: (option?: number) => Promise<T>;
  onAdd?: () => void;
  /** Cómo se llama cada fila para el lector de pantalla: «Correo de Ana Pérez». */
  rowName?: (row: T) => string;
  save: (row: T) => Promise<T>;
  remove: (id: number) => Promise<unknown>;
  onChanged?: () => void;
}) {
  const [adding, setAdding] = useState(false);

  async function attempt(action: () => Promise<void>, error: string) {
    try {
      await action();
      onChanged?.();
    } catch (err) {
      notifyError(error, err instanceof Error ? err.message : undefined);
    }
  }

  async function add(option?: number) {
    if (onAdd) return onAdd();
    if (!create) return;
    setAdding(true);
    await attempt(async () => { await rows.added(await create(option)); }, texts.addFailed);
    setAdding(false);
  }

  const saveRow = (row: T) => attempt(async () => {
    await rows.updated(await save(row));
    notifySuccess(texts.saved);
  }, texts.saveFailed);

  async function removeRow(id: number) {
    if (!await confirmDelete({ title: texts.confirm, text: texts.confirmText })) return;
    await attempt(async () => {
      await remove(id);
      await rows.removed(id);
      notifySuccess("Eliminado");
    }, "No se pudo eliminar");
  }

  return (
    <article className="panel">
      <div className="panel-head">
        <h3>{texts.title}</h3>
        {canEdit && addLabel ? <div className="panel-actions"><button className="button button-primary" type="button" onClick={() => add()} disabled={adding || addDisabled}>{addLabel}</button></div> : null}
      </div>
      {options ? (
        <div className="panel-actions">
          {canEdit ? options.map((option) => (
            <button key={option.id} className="button button-ghost !whitespace-normal max-w-full [overflow-wrap:anywhere]" type="button" disabled={adding} onClick={() => add(option.id)}>{option.label}</button>
          )) : null}
        </div>
      ) : null}
      <div className="table-like">
        <div className="table-row table-head table-row-wide">{columns.map(({ label }) => <span key={label}>{label}</span>)}<span>{canEdit ? "Acciones" : ""}</span></div>
        {failed ? <p className="form-error" role="alert">{texts.failed}</p> : rows.rows.length === 0 ? <div className="empty-state">{texts.empty}</div> : null}
        {rows.rows.map((row) => (
          <div className="table-row table-row-wide" key={row.id}>
            {columns.map(({ label, field, type, maxLength, render }) => {
              const nombre = rowName ? `${label} de ${rowName(row)}` : label;
              if (field && type === "checkbox") return (
                <label key={label} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" aria-label={nombre} checked={Boolean(row[field])} disabled={!canEdit}
                    onChange={(e) => rows.edit(row.id, { [field]: e.target.checked } as Partial<T>)} />
                  {render?.(row)}
                </label>
              );
              return field ? (
                <input key={label} type={type} readOnly={!canEdit} aria-label={nombre} placeholder={type ? undefined : label} value={String(row[field] ?? "")}
                  maxLength={maxLength}
                  onChange={(e) => rows.edit(row.id, { [field]: type ? e.target.value || null : e.target.value } as Partial<T>)} />
              ) : <span key={label}>{render?.(row)}</span>;
            })}
            {canEdit ? (
              <div className="panel-actions">
                <button className="button button-secondary" type="button" onClick={() => saveRow(row)}>Guardar</button>
                <button className="button button-ghost" type="button" onClick={() => removeRow(row.id)}>Eliminar</button>
              </div>
            ) : <span />}
          </div>
        ))}
      </div>
    </article>
  );
}
