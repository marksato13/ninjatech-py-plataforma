import { useState, type FormEvent } from "react";
import type { Installment, Proposal, Version } from "@/lib/api/estimates";
import { confirmAction } from "@/lib/alerts";
import { money, splitPlan } from "./estimate-math";
import css from "./estimate.module.css";

const initial = [
  { title: "Inicio", percent: "50", due_date: null },
  { title: "Validación", percent: "30", due_date: null },
  { title: "Entrega", percent: "20", due_date: null },
];

export function PaymentPlan({ current, publish }: { current: Version; publish: (plan: Proposal) => void }) {
  const [amount, setAmount] = useState("");
  const [rows, setRows] = useState<Installment[]>(initial);
  const amounts = splitPlan(amount, rows);
  const total = rows.reduce((sum, row) => sum + Math.round(Number(row.percent) * 100), 0) / 100;
  function patch(index: number, changes: Partial<Installment>) {
    setRows(rows.map((row, i) => i === index ? { ...row, ...changes } : row));
  }
  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!amounts || !await confirmAction({
      title: "¿Publicar los hitos en el portal?",
      text: `El cliente verá ${rows.length} hitos por ${money(amount, current.currency)} en total. Los costos internos se mantienen privados.`,
      confirmText: "Publicar hitos",
    })) return;
    publish({ revision: current.revision, amount, installments: rows, confirm: true });
  }
  return <form onSubmit={confirm} className={css.block}>
    <h4>Propuesta de cobro</h4>
    <p>Usa el precio acordado en la cotización. Los costos internos y las cuotas mensuales no se trasladan automáticamente.</p>
    <label>Precio acordado ({current.currency})
      <input required type="number" step="0.01" min="0.01" max="9999999999.99" value={amount}
        placeholder="0.00" onChange={e => setAmount(e.target.value)} />
    </label>
    {rows.map((row, i) => <div className={css.row} key={i}>
      <label>Hito {i + 1}<input required minLength={3} maxLength={120} value={row.title}
        onChange={e => patch(i, { title: e.target.value })} /></label>
      <label>Porcentaje<input required type="number" step="0.01" min="0.01" max="100" value={row.percent}
        onChange={e => patch(i, { percent: e.target.value })} /></label>
      <label>Vence (opcional)<input type="date" value={row.due_date ?? ""}
        onChange={e => patch(i, { due_date: e.target.value || null })} /></label>
      <strong>{amounts ? money(amounts[i], current.currency) : "—"}</strong>
      <button type="button" className="button button-secondary" disabled={rows.length === 1}
        aria-label={`Quitar hito ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Quitar</button>
    </div>)}
    <p aria-live="polite">{total} % distribuido. {total !== 100 ? "Debe sumar 100 %." :
      amount && !amounts ? "Revisa el monto. Cada hito debe recibir al menos un céntimo." : "El último hito absorbe el redondeo."}</p>
    <div className={css.actions}>
      <button type="button" className="button button-secondary" disabled={rows.length >= 12}
        onClick={() => setRows([...rows, { title: "", percent: "", due_date: null }])}>Añadir hito</button>
      <button className="button button-primary" disabled={!amounts}>Revisar y publicar hitos</button>
    </div>
  </form>;
}
