import type { CotizacionDetalle, EventoTrabajo, OrdenDetalle } from "@/lib/api";
import { fechaCorta } from "@/components/ninja-dev/etiquetas";
import { dinero, ITEM } from "./etiquetas";
import s from "./ordenes.module.css";

type Etiquetas = Record<string, { texto: string; clase: string }>;

export function Insignia({ estado, de }: { estado: string; de: Etiquetas }) {
  const e = de[estado];
  return <span className={`badge ${e?.clase ?? "badge-draft"}`}>{e?.texto ?? estado}</span>;
}

export function Historial({ eventos, de }: { eventos: EventoTrabajo[]; de: Etiquetas }) {
  return (
    <article className="panel" style={{ display: "grid", gap: 12 }}>
      <h3 style={{ margin: 0 }}>Historial</h3>
      <ol className={s.historial}>
        {eventos.map((e, n) => (
          <li key={n}>
            <strong>{de[e.to_status]?.texto ?? e.to_status}</strong>
            <span className="muted-small">{fechaCorta(e.created_at)}</span>
            {e.note ? <p className={`doc-summary ${s.texto}`}>{e.note}</p> : null}
          </li>
        ))}
      </ol>
    </article>
  );
}

export const COBRO = {
  standard: "Base", setup: "Puesta en marcha", renewal: "Renovación", optional: "Opcional",
};

export function OfertaCotizada({ q }: { q: CotizacionDetalle }) {
  const offer = q.catalog_snapshot;
  if (!offer) return null;
  return (
    <section aria-label="Oferta de referencia" className="grid min-w-0 gap-2 rounded-xl border border-[var(--line)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{offer.title}</strong>
        <span className="badge">{offer.revision ? "Revisión " + offer.revision : "Ficha inicial"}</span>
      </div>
      {offer.summary && <p className={s.texto}>{offer.summary}</p>}
      {offer.components.length > 0 && (
        <ul className="grid gap-2">
          {offer.components.map((part, index) => (
            <li key={index} className="flex flex-wrap justify-between gap-x-4 border-t border-[var(--line)] pt-2">
              <span>{part.title}</span>
              <strong className="tabular-nums">{part.quantity} {part.unit}{part.duration_months ? " · " + part.duration_months + " meses" : ""}</strong>
            </li>
          ))}
        </ul>
      )}
      <p className="muted-small">Oferta de referencia. Las partidas incluidas definen el alcance contratado.</p>
    </section>
  );
}

export function ItemsDeCotizacion({ q }: { q: CotizacionDetalle }) {
  return (
    <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
      <OfertaCotizada q={q} />
      <div>
        {q.items.map((i, n) => (
          <div className={s.linea} key={n}>
            <span>{i.description} <span className="muted-small">{ITEM[i.kind]}
              {i.billing && i.billing !== "standard" && <> · {COBRO[i.billing]}{i.billing === "optional" ? " (fuera del total)" : ""}</>}
            </span></span>
            <span className={s.numero}>{Number(i.quantity)} × {dinero(i.unit_price, q.currency)} = {dinero(i.line_total, q.currency)}</span>
          </div>
        ))}
      </div>
      <div className={s.totales}>
        <span>Subtotal: {dinero(q.subtotal, q.currency)}</span>
        <span>IGV: {dinero(q.tax, q.currency)}</span>
        <strong>Total: {dinero(q.total, q.currency)}</strong>
      </div>
    </div>
  );
}

/** Lo que hay que hacer y dónde. Sin montos: la API no se los da a quien atiende. */
export function DatosDeOrden({ o }: { o: OrdenDetalle }) {
  const filas: [string, string | null | undefined][] = [
    ["Cliente", o.client_name],
    ["Sede", o.site_name],
    ["Dirección", o.site_address],
    ["Contacto", [o.contact_name, o.contact_phone].filter(Boolean).join(", ")],
    ["Responsable", o.assignee_name],
    ["Programada", o.scheduled_for && fechaCorta(o.scheduled_for)],
    ["Iniciada", o.started_at && fechaCorta(o.started_at)],
    ["Terminada", o.completed_at && fechaCorta(o.completed_at)],
    ["Nota de cierre", o.completion_note],
  ];
  return (
    <div style={{ display: "grid", gap: 14, minWidth: 0 }}>
      <dl className={s.datos}>
        {filas.filter(([, v]) => v).map(([k, v]) => [<dt className="muted-small" key={k}>{k}</dt>, <dd key={`${k}-v`}>{v}</dd>])}
      </dl>
      <div>
        <p className="card-label" style={{ margin: 0 }}>Trabajo</p>
        {o.items.map((i, n) => (
          <div className={s.linea} key={n}>
            <span>{i.description} <span className="muted-small">{ITEM[i.kind]}</span></span>
            <span className={s.numero}>{Number(i.quantity)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
