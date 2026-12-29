"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ClipboardCheck, ClipboardList, Plus, RefreshCw, Trash2 } from "lucide-react";

import {
  reviewQuote, sendQuote, updateQuote, type CotizacionDetalle, type CotizacionInput,
  type QuoteReview, type TipoItem, type CobroPartida,
} from "@/lib/api";
import { askReason, confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { ApiError } from "@/lib/session-expired";
import { diaDeLima, dinero, ITEM } from "./etiquetas";
import { COBRO, ItemsDeCotizacion, OfertaCotizada } from "./piezas";
import s from "./ordenes.module.css";

const IGV = 0.18; // Solo para la vista previa. El servidor calcula el total y aplica el tope.
const centavos = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const titles: Record<QuoteReview["status"], string> = {
  not_required: "Sin revisión de gerencia",
  required: "Se requiere revisión de gerencia",
  pending: "En revisión de gerencia",
  approved: "Gerencia autorizó el envío",
  changes_requested: "Gerencia pidió cambios",
};

export function ReviewSummary({ q }: { q: CotizacionDetalle }) {
  const review = q.review;
  if (!review) return <p role="alert">No se pudo verificar la revisión de gerencia. Actualiza la cotización.</p>;
  const Icon = review.status === "approved" ? ClipboardCheck : ClipboardList;
  return (
    <div className="grid gap-2 border-l-4 border-[var(--brand-text)] bg-[var(--primary-soft)] p-3" role="status">
      <div className={s.fila}>
        <Icon size={18} aria-hidden="true" />
        <strong>{titles[review.status]}</strong>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
        <span>Total guardado <strong>{dinero(q.total, q.currency)}</strong></span>
        {review.limit !== null ? <span>Tope sin revisión <strong>{dinero(review.limit, q.currency)}</strong></span> : null}
      </div>
      {review.note && <p className={s.texto}><strong>Observación interna. </strong>{review.note}</p>}
    </div>
  );
}

const success = {
  save: "Borrador guardado",
  request: "Revisión solicitada",
  approve: "Envío autorizado por gerencia",
  return: "Borrador devuelto con observaciones",
  send: "Cotización enviada",
};
type Action = keyof typeof success;

function editableItems(q: CotizacionDetalle) {
  return q.items.map(({ kind, description, quantity, unit_price, billing = "standard" }) => ({ kind, description, quantity, unit_price, billing }));
}

// La copia vive solo en esta pantalla. Nunca se aplica a otra revisión de forma automática.
export type UnsavedQuote = { id: number; revision: number; draft?: CotizacionInput; note?: string };

export function ConflictCopy({ copy }: { copy: UnsavedQuote }) {
  const draft = copy.draft;
  return (
    <aside className="panel grid gap-2" aria-label="Cambios sin guardar">
      <strong>Copia de tus cambios sin guardar</strong>
      <p className="muted-small">
        Compara lo que escribiste en la revisión {copy.revision} con la versión actual.
        Copia lo que necesites antes de salir o recargar esta página.
      </p>
      {copy.note && <p className={s.texto}>{copy.note}</p>}
      {draft && (
        <>
          <span>Vigencia {draft.valid_until} · {draft.currency} · {draft.with_igv ? "Con IGV" : "Sin IGV"}</span>
          {!draft.items.length && <span>Sin ítems</span>}
          {draft.items.map((item, index) => (
            <div className={s.linea} key={index}>
              <span>{ITEM[item.kind]} · {COBRO[item.billing ?? "standard"]} · {item.description}</span>
              <strong className={s.numero}>{item.quantity} × {dinero(item.unit_price, draft.currency)}</strong>
            </div>
          ))}
        </>
      )}
    </aside>
  );
}

export function EditorCotizacion({ q, onCambio, onRefresh, onConflict }: {
  q: CotizacionDetalle; onCambio: (q: CotizacionDetalle) => void; onRefresh: () => Promise<void>;
  onConflict: (copy: UnsavedQuote) => void;
}) {
  const [items, setItems] = useState(() => editableItems(q));
  const [hasta, setHasta] = useState(q.valid_until);
  const [moneda, setMoneda] = useState(q.currency);
  const [refresh, setRefresh] = useState(false);
  const initialTax = q.items.length === 0 || Number(q.subtotal) === 0 || Number(q.tax) > 0;
  const [igv, setIgv] = useState(initialTax);
  const review = q.review;
  const dirty = refresh || hasta !== q.valid_until || moneda !== q.currency || igv !== initialTax ||
    JSON.stringify(items) !== JSON.stringify(editableItems(q));
  const expired = q.valid_until < diaDeLima();
  const valid = !expired && q.items.some(item => item.billing !== "optional") &&
    (!q.catalog_snapshot || Number(q.subtotal) > 0);
  const locked = !review || review.status === "pending";
  const canSend = review?.status === "not_required" || review?.status === "approved";
  const draft: CotizacionInput = { items, refresh_catalog: refresh, valid_until: hasta, currency: moneda, with_igv: igv };
  const mutation = useMutation({
    mutationFn: ({ action, note }: { action: Action; note?: string }) => {
      if (!review) throw new Error("Actualiza la cotización para verificar el estado.");
      if (action === "save") return updateQuote(q.id, draft, review.revision);
      // Enviar la revisión autorizada tal como está, sin volver a guardarla.
      if (action === "send") return sendQuote(q.id, review.revision);
      return reviewQuote(q.id, review.revision, action, note);
    },
    onSuccess: (v, { action }) => {
      setRefresh(false);
      notifySuccess(success[action]);
      onCambio(v);
    },
    onError: async (error: unknown, { action, note }) => {
      if (error instanceof ApiError && error.status === 409) {
        const preserve = action === "save" || action === "return";
        if (preserve && review) {
          onConflict({ id: q.id, revision: review.revision, draft: action === "save" ? draft : undefined, note });
        }
        await onRefresh();
        notifyError(preserve ? "Tu edición quedó en una copia temporal" : "No se aplicó la acción", error.message);
      } else {
        notifyError("No se pudo actualizar la cotización", error instanceof Error ? error.message : undefined);
      }
    },
  });

  const poner = (n: number, cambio: Partial<(typeof items)[number]>) => setItems(items.map((x, k) => (k === n ? { ...x, ...cambio } : x)));
  const subtotal = centavos(items.filter(i => i.billing !== "optional").reduce((t, i) => t + centavos((Number(i.quantity) || 0) * (Number(i.unit_price) || 0)), 0));
  const impuesto = igv ? centavos(subtotal * IGV) : 0;
  const busy = mutation.isPending;

  function guidance() {
    if (dirty) return review?.status === "approved"
      ? "Guardar los cambios anula la autorización de gerencia."
      : "Guarda los cambios para comprobar si el total requiere revisión.";
    if (expired) return locked
      ? "La vigencia terminó. Gerencia debe devolver el borrador para corregir la fecha."
      : "Actualiza la fecha de vigencia y guarda el borrador.";
    if (!items.length) return "Añade al menos un ítem para continuar.";
    if (items.every(i => i.billing === "optional")) return "Incluye al menos una partida que no sea opcional.";
    if (q.catalog_snapshot && !subtotal) return "Completa los precios para poder enviar la oferta.";
    switch (review?.status) {
      case "pending": return "El borrador está bloqueado mientras gerencia lo revisa.";
      case "changes_requested": return "Corrige el borrador según la observación y guarda los cambios. Si el total aún supera el tope, solicita otra revisión.";
      case "required": return "El total supera el tope. Solicita el visto bueno antes de enviar.";
      default: return "El cliente verá esta cotización cuando la envíes.";
    }
  }

  async function confirm(action: "send" | "approve" | "request") {
    const total = dinero(q.total, q.currency);
    const prompt = {
      request: { title: "¿Solicitar revisión de gerencia?", text: `El borrador de ${total} quedará bloqueado hasta que gerencia responda.`, confirmText: "Solicitar revisión" },
      approve: { title: "¿Autorizar el envío?", text: `La cotización de ${total} seguirá como borrador hasta que el equipo la envíe al cliente.`, confirmText: "Autorizar envío" },
      send: { title: "¿Enviar la cotización?", text: `El cliente la verá en su portal por ${total}. Después solo se cambia con una versión nueva.`, confirmText: "Enviar cotización" },
    };
    if (await confirmAction(prompt[action])) mutation.mutate({ action });
  }

  async function requestChanges() {
    const note = await askReason({
      title: "¿Qué debe corregir el equipo?", text: "La observación es interna. Indica el ítem y el cambio que necesitas.",
      placeholder: "Ejemplo: corrige la cantidad de horas de instalación.",
      confirmText: "Devolver con observaciones", minLength: 1, maxLength: 500,
    });
    if (note?.trim()) mutation.mutate({ action: "return", note: note.trim() });
  }

  return (
    <form className="panel entity-form" style={{ display: "grid", gap: 14 }}
      onSubmit={e => {
        e.preventDefault();
        if (!busy && !locked && dirty) mutation.mutate({ action: "save" });
      }}>
      <ReviewSummary q={q} />
      {locked ? <ItemsDeCotizacion q={q} /> : (
        <fieldset className="grid min-w-0 gap-3" disabled={busy}>
          {q.catalog_snapshot && (
            <>
              <OfertaCotizada q={q} />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={refresh} onChange={e => setRefresh(e.target.checked)} />
                <span>Actualizar la ficha del catálogo al guardar. Se conservan las partidas y precios para que los revises.</span>
              </label>
            </>
          )}
          {items.map((i, n) => (
            <div className={s.item} key={n}>
              <div className="col-span-full flex flex-wrap items-center gap-3">
                <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  Partida {n + 1}
                  <select value={i.billing} onChange={e => poner(n, { billing: e.target.value as CobroPartida })}>
                    {Object.entries(COBRO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                {i.billing === "optional" && <span className="muted-small">Fuera del total, IGV y orden de trabajo</span>}
                {i.billing === "renewal" && <span className="muted-small">Se cobra en esta propuesta. Indica el período en la descripción.</span>}
              </div>
              <label className={s.campo}>
                <span className="muted-small">Tipo</span>
                <select value={i.kind} onChange={(e) => poner(n, { kind: e.target.value as TipoItem })}>
                  {Object.entries(ITEM).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className={`${s.campo} ${s.ancho}`}>
                <span className="muted-small">Descripción</span>
                <input value={i.description} onChange={(e) => poner(n, { description: e.target.value })} maxLength={300} required />
              </label>
              <label className={s.campo}>
                <span className="muted-small">Cantidad</span>
                <input type="number" min="0.01" max="100000" step="0.01" value={i.quantity} onChange={(e) => poner(n, { quantity: e.target.value })} required />
              </label>
              <label className={s.campo}>
                <span className="muted-small">Precio unitario</span>
                <input type="number" min="0" max="10000000" step="0.01" value={i.unit_price} onChange={(e) => poner(n, { unit_price: e.target.value })} required />
              </label>
              <button className="button button-ghost button-icon" type="button" aria-label={`Quitar ítem ${n + 1}`}
                onClick={() => setItems(items.filter((_, k) => k !== n))}>
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>
          ))}
          <div className={s.fila}>
            <button className="button button-secondary button-sm" type="button" disabled={items.length >= 100}
              onClick={() => setItems([...items, { kind: "labor", billing: "standard", description: "", quantity: "1", unit_price: "0" }])}>
              <Plus size={14} aria-hidden="true" /> Añadir ítem
            </button>
          </div>
          <div className={s.fila}>
            <label className={s.campo}>
              <span className="muted-small">Vigente hasta</span>
              <input type="date" min={diaDeLima()} value={hasta} onChange={(e) => setHasta(e.target.value)} required />
            </label>
            <label className={s.campo}>
              <span className="muted-small">Moneda</span>
              <select value={moneda} onChange={(e) => setMoneda(e.target.value as "PEN" | "USD")}>
                <option value="PEN">Soles</option>
                <option value="USD">Dólares</option>
              </select>
            </label>
            <label className={s.fila}>
              <input type="checkbox" checked={igv} onChange={(e) => setIgv(e.target.checked)} /> Aplicar IGV
            </label>
          </div>
        </fieldset>
      )}
      {dirty && (
        <div className={s.totales} role="status">
          <span className="muted-small">Vista previa sin guardar</span>
          <span>Subtotal {dinero(subtotal, moneda)}</span>
          <span>IGV {dinero(impuesto, moneda)}</span>
          <strong>Total {dinero(subtotal + impuesto, moneda)}</strong>
        </div>
      )}
      {review && <p className="muted-small">{guidance()}</p>}
      <div className={s.fila}>
        {dirty && !locked && (
          <button className="button button-primary" type="submit" disabled={busy}>Guardar borrador</button>
        )}
        {!dirty && valid && canSend && (
          <button className="button button-primary" type="button" disabled={busy} onClick={() => confirm("send")}>Enviar cotización</button>
        )}
        {!dirty && valid && review?.status === "required" && (
          <button className="button button-primary" type="button" disabled={busy} onClick={() => confirm("request")}>Solicitar revisión</button>
        )}
        {review?.status === "pending" && review.can_review && (
          <>
            {valid && <button className="button button-primary" type="button" disabled={busy} onClick={() => confirm("approve")}>Autorizar envío</button>}
            <button className="button button-secondary" type="button" disabled={busy} onClick={requestChanges}>Devolver con observaciones</button>
          </>
        )}
        {locked && (
          <button className="button button-ghost" type="button" disabled={busy} onClick={onRefresh}>
            <RefreshCw size={16} aria-hidden="true" /> Actualizar estado
          </button>
        )}
      </div>
    </form>
  );
}
