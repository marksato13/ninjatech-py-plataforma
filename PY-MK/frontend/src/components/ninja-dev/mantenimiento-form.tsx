"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/query-state";
import { confirmAction } from "@/lib/alerts";
import type { MaintenancePolicy } from "@/lib/api/maintenance";
import { fechaCorta } from "./etiquetas";
import { OVERAGE, PLANS, PRIORITIES, terms } from "./mantenimiento-datos";
import s from "./mantenimiento.module.css";

const SAMPLES = {
  esencial: { included_hours: 4, critical: 8, high: 12, medium: 16, low: 16 },
  operativo: { included_hours: 12, critical: 4, high: 6, medium: 8, low: 8 },
};
const EMPTY: MaintenancePolicy = {
  plan: "dedicado", included_hours: 0, critical: 0, high: 0, medium: 0, low: 0,
  include_warranty: false, include_changes: false, overage: "approve", holidays: [],
};
const FIELDS = { included_hours: "Horas incluidas", ...PRIORITIES };

type Props = {
  month: string;
  initial: MaintenancePolicy | null;
  revision: number;
  stale: boolean;
  error?: string;
  saving: boolean;
  save: (revision: number, policy: MaintenancePolicy) => void;
  cancel: () => void;
};

export function MaintenanceForm({ month, initial, revision, stale, error, saving, save, cancel }: Props) {
  const [policy, setPolicy] = useState(initial ?? EMPTY);
  const [day, setDay] = useState("");
  const [checking, setChecking] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const busy = saving || checking;

  function change(fields: Partial<MaintenancePolicy>) {
    setPolicy((previous) => ({ ...previous, ...fields }));
  }

  const invalid = (n: number) => !Number.isInteger(n) || n < 1 || n > 744;
  const deadlineOrder = policy.critical <= policy.high && policy.high <= policy.medium && policy.medium <= policy.low;
  const ready = !Object.keys(FIELDS).some((key) => invalid(policy[key as keyof typeof FIELDS]));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (busy || stale || !ready || !deadlineOrder || day) return;
    setChecking(true);
    try {
      if (await confirmAction({
        title: `¿Guardar el acuerdo de ${month}?`,
        text: `${PLANS[policy.plan]} · ${policy.included_hours} h. ${terms(policy)}. Solo aplica a este mes. No genera cobros.`,
        confirmText: "Confirmar acuerdo",
      })) save(revision, policy);
    } finally {
      setChecking(false);
    }
  }

  return (
    <form className={s.form} onSubmit={submit} noValidate>
      <h4>Condiciones de {month}</h4>
      <div className={s.actions}>
        <label className={s.field}>Plan mensual
          <select value={policy.plan} disabled={busy} onChange={(e) => change({ plan: e.target.value as MaintenancePolicy["plan"] })}>
            {Object.entries(PLANS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        {policy.plan !== "dedicado" && (
          <Button variant="secondary" disabled={busy}
            onClick={() => { if (policy.plan !== "dedicado") change(SAMPLES[policy.plan]); }}>
            Usar horas de ejemplo
          </Button>
        )}
      </div>
      <p className="muted-small">Confirma las horas del mes y el plazo para responder por primera vez según la prioridad. Usa horas hábiles enteras.</p>
      <div className={s.grid}>
        {Object.entries(FIELDS).map(([field, label]) => {
          const key = field as keyof typeof FIELDS;
          const value = policy[key];
          const problem = (submitted || value !== 0) && invalid(value);
          return (
            <label key={key} className={s.field}>{label}
              <input type="number" value={value || ""} required disabled={busy} min={1} max={744} step={1}
                aria-label={label} aria-invalid={problem} onChange={(e) => change({ [key]: Number(e.target.value) })} />
              {problem && <span role="alert">Escribe de 1 a 744 horas enteras.</span>}
            </label>
          );
        })}
      </div>
      {ready && !deadlineOrder && <ErrorState>El plazo de una prioridad más urgente no puede ser mayor.</ErrorState>}
      <div>
        <label className={s.check}>
          <input type="checkbox" checked={policy.include_warranty} disabled={busy}
            onChange={(e) => change({ include_warranty: e.target.checked })} />
          Descontar incidencias en garantía
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={policy.include_changes} disabled={busy}
            onChange={(e) => change({ include_changes: e.target.checked })} />
          Descontar solicitudes de cambio
        </label>
      </div>
      <label className={s.field}>Si se agotan las horas
        <select value={policy.overage} disabled={busy} onChange={(e) => change({ overage: e.target.value as MaintenancePolicy["overage"] })}>
          {Object.entries(OVERAGE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <div className={s.actions}>
        <label className={s.field}>Feriado o día sin atención
          <input type="date" value={day} disabled={busy} onChange={(e) => setDay(e.target.value)} />
        </label>
        <Button variant="secondary" disabled={busy || !day || policy.holidays.includes(day) || policy.holidays.length >= 60}
          onClick={() => { change({ holidays: [...policy.holidays, day].sort() }); setDay(""); }}>Añadir día</Button>
        {day && <Button variant="ghost" disabled={busy} onClick={() => setDay("")}>Limpiar fecha</Button>}
      </div>
      {day && policy.holidays.includes(day) && <p role="alert">Ya se excluyó este día. Limpia la fecha para continuar.</p>}
      {policy.holidays.length >= 60 && <p role="alert">Solo se admiten 60 días sin atención.</p>}
      {day && submitted && <p role="alert">Añade el día o limpia la fecha antes de guardar.</p>}
      {policy.holidays.length > 0 && <div className={s.actions}>
        {policy.holidays.map((date) => <Button variant="secondary" key={date} disabled={busy} onClick={() =>
          change({ holidays: policy.holidays.filter((item) => item !== date) })}>Quitar {fechaCorta(date)}</Button>)}
      </div>}
      {error && <ErrorState>{error}</ErrorState>}
      {stale && <ErrorState>El acuerdo cambió. Revisa tus valores y descarta el borrador para editar la última versión.</ErrorState>}
      <div className={s.actions}>
        <button className="button button-primary" type="submit" disabled={busy || stale}>
          {saving ? "Guardando…" : "Guardar acuerdo"}
        </button>
        <Button variant="ghost" disabled={busy} onClick={cancel}>Descartar borrador</Button>
      </div>
    </form>
  );
}
