import { useState } from "react";
import type { Draft, Line, Overview } from "@/lib/api/estimates";
import type { Moneda } from "@/lib/api/payments";
import { lineCost, money } from "./estimate-math";
import css from "./estimate.module.css";

export const kinds = { labor: "Equipo", infra: "Infraestructura", license: "Licencia", support: "Soporte" };
const blank: Line = { kind: "labor", role: "", hours: "1", unit_cost: "", risk_percent: "0", recurring: false };

export function EstimateEditor({ data, save, cancel }: {
  data: Overview; save: (draft: Draft) => void; cancel?: () => void;
}) {
  const last = data.versions[0];
  const [currency, setCurrency] = useState<Moneda>(last?.currency ?? "PEN");
  const [lines, setLines] = useState<Line[]>(last?.items ?? [blank]);
  const prices = lines.map(lineCost);
  const total = (monthly: boolean) => lines.reduce((sum, line, i) =>
    line.recurring === monthly ? sum + (prices[i] ?? 0) : sum, 0) / 100;
  const rates = data.rates.filter(r => r.currency === currency);
  function patch(index: number, values: Partial<Line>) {
    setLines(lines.map((line, i) => i === index ? { ...line, ...values } : line));
  }
  function add(line: Line) {
    setLines(lines.length === 1 && lines[0] === blank ? [line] : [...lines, line]);
  }
  function changeCurrency(next: Moneda) {
    setCurrency(next);
    // Nunca interpretar una tarifa en otra moneda.
    setLines(lines.map(line => ({ ...line, unit_cost: "" })));
  }
  return <form className={css.block} onSubmit={e => {
    e.preventDefault();
    save({ items: lines, currency, revision: last?.revision ?? 0 });
  }}>
    <div className={css.actions}>
      <h4>Versión {last ? last.version + 1 : 1} · Costos internos</h4>
      <label>Moneda<select value={currency} onChange={e => changeCurrency(e.target.value as Moneda)}>
        <option value="PEN">Soles</option><option value="USD">Dólares</option>
      </select></label>
    </div>
    <p>El riesgo se suma al costo de cada concepto. Cambiar de moneda limpia los costos unitarios.</p>
    {data.proposals.length > 0 && <div className={css.actions}>Horas propuestas
      {data.proposals.map(item => <button key={item.user_id + "-" + item.role} className="button button-secondary"
        disabled={lines.length >= 50} type="button" onClick={() => add({ ...blank,
          hours: item.hours, role: item.role, unit_cost: rates.find(r => r.role === item.role)?.unit_cost ?? "" })}>
        + {item.role} · {item.hours} h · #{item.user_id}
      </button>)}
    </div>}
    {lines.map((line, i) => {
      const rate = line.kind === "labor" && rates.find(r => r.role === line.role.trim());
      return <div className={css.item} key={i} role="group" aria-label={`Concepto ${i + 1}`}>
        <div className={css.row}>
          <label>Tipo<select value={line.kind} onChange={e => patch(i, { kind: e.target.value as Line["kind"] })}>
            {Object.entries(kinds).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
          </select></label>
          <label>{line.kind === "labor" ? "Rol" : "Concepto"}
            <input required minLength={2} maxLength={100} value={line.role}
              placeholder={line.kind === "labor" ? "Ej. Diseño UX" : "Ej. Hosting"}
              list={line.kind === "labor" ? "project-rates" : undefined}
              onChange={e => patch(i, { role: e.target.value })} /></label>
          <label>{line.kind === "labor" ? "Horas" : "Unidades"}
            <input required type="number" min="0.01" max="999999.99" step="0.01" value={line.hours}
              onChange={e => patch(i, { hours: e.target.value })} /></label>
          <label>{line.kind === "labor" ? "Costo por hora" : "Costo unitario"}
            <input required type="number" min="0.01" max="9999999999.99" step="0.01" value={line.unit_cost}
              onChange={e => patch(i, { unit_cost: e.target.value })} /></label>
          <label>Riesgo (%)<input required type="number" min="0" max="100" step="0.01" value={line.risk_percent}
            onChange={e => patch(i, { risk_percent: e.target.value })} /></label>
        </div>
        <div className={css.actions}>
          <label className={css.check}><input type="checkbox" checked={line.recurring}
            onChange={e => patch(i, { recurring: e.target.checked })} /> Mensual</label>
          {rate && <button type="button" className="button button-secondary" onClick={() => patch(i, { unit_cost: rate.unit_cost })}>
            Usar tarifa anterior · {money(rate.unit_cost, currency)}</button>}
          <strong>{prices[i] ? money(Number(prices[i]) / 100, currency) : "—"}</strong>
          {lines.length > 1 && <button className="button button-secondary" type="button"
            aria-label={`Quitar concepto ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>Quitar</button>}
        </div>
      </div>;
    })}
    <datalist id="project-rates">{rates.map(r => <option key={r.role} value={r.role} />)}</datalist>
    <div className={css.actions}>
      <button className="button button-secondary" type="button" disabled={lines.length >= 50}
        onClick={() => setLines([...lines, blank])}>Añadir concepto</button>
      <span aria-live="polite">{prices.includes(null) ? "Completa los importes para ver los totales." :
        `Único · ${money(total(false), currency)}  /  Mensual · ${money(total(true), currency)}`}</span>
    </div>
    <div className={css.actions}>
      <button className="button button-primary" disabled={prices.includes(null)}>Guardar versión</button>
      {cancel && <button type="button" className="button button-secondary" onClick={cancel}>Cancelar</button>}
    </div>
  </form>;
}
