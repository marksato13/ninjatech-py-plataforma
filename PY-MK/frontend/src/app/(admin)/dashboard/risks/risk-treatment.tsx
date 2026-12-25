"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { fechaCorta } from "@/components/ninja-dev/etiquetas";
import { fecha } from "@/components/portal/etiquetas";
import { askReason, notifyError, notifySuccess } from "@/lib/alerts";
import {
  acceptRisk,
  addRiskControl,
  removeRiskControl,
  updateRiskControl,
  updateRiskFactors,
  updateRiskTreatment,
  type RiskControlStatus,
  type RiskItem,
  type RiskTreatmentChanges,
} from "@/lib/api";
import { getComplianceSoa } from "@/lib/api/compliance";
import { QK } from "@/lib/query-keys";

import styles from "./risks.module.css";

// 25-P3. El valor que viaja al backend se queda en inglés; solo cambia lo que se lee.
export const TREATMENT_LABEL: Record<string, string> = {
  mitigate: "Mitigar", transfer: "Transferir", avoid: "Evitar", accept: "Aceptar",
};
export const STATUS_LABEL: Record<string, string> = {
  identified: "Identificado", assessed: "Valorado", treated: "Tratado", accepted: "Aceptado", closed: "Cerrado",
};
const CONTROL_STATUS_LABEL: Record<RiskControlStatus, string> = {
  planned: "Planificado", in_progress: "En curso", implemented: "Implementado",
};
// Aceptar no está en las listas: es una acción propia, con justificación.
const EDITABLE_TREATMENTS = ["mitigate", "transfer", "avoid"];
const EDITABLE_STATUSES = ["identified", "assessed", "treated", "closed"];

function errorText(error: unknown) {
  return error instanceof Error ? error.message : undefined;
}

const LEVELS = [1, 2, 3, 4, 5];

type Props = { risk: RiskItem; isAdmin: boolean };

/** Lo que se decide sobre un riesgo: su valoración, el tratamiento y los controles del plan. */
export function RiskTreatment({ risk, isAdmin }: Props) {
  const queryClient = useQueryClient();
  const [newControl, setNewControl] = useState({ control_id: 0, due_date: "" });

  const soaQuery = useQuery({
    queryKey: QK.complianceSoa(risk.client_id),
    queryFn: () => getComplianceSoa(risk.client_id),
    enabled: isAdmin,
    retry: false,
  });

  const refresh = (updated: RiskItem) => {
    queryClient.setQueryData<RiskItem[]>(QK.risks(), (old) => old?.map((r) => (r.id === updated.id ? updated : r)));
    void queryClient.invalidateQueries({ queryKey: QK.risks() });
  };

  const saveFactors = useMutation({
    mutationFn: ({ likelihood, impact }: Pick<RiskItem, "likelihood" | "impact">) => updateRiskFactors(risk.id, likelihood, impact),
    onSuccess: (r) => { refresh(r); notifySuccess("Valoración guardada"); },
    onError: (e) => notifyError("No se pudo guardar la valoración", errorText(e)),
  });
  const saveTreatment = useMutation({
    mutationFn: ({ id, changes }: { id: number; changes: RiskTreatmentChanges }) => updateRiskTreatment(id, changes),
    onSuccess: (r) => { refresh(r); notifySuccess("Tratamiento guardado"); },
    onError: (e) => notifyError("No se pudo guardar el tratamiento", errorText(e)),
  });
  const addControl = useMutation({
    mutationFn: (id: number) => addRiskControl(id, { control_id: newControl.control_id, due_date: newControl.due_date || null }),
    onSuccess: (r) => { refresh(r); setNewControl({ control_id: 0, due_date: "" }); notifySuccess("Control agregado al plan"); },
    onError: (e) => notifyError("No se pudo agregar el control", errorText(e)),
  });
  const changeControl = useMutation({
    mutationFn: ({ id, rc, status }: { id: number; rc: number; status: RiskControlStatus }) => updateRiskControl(id, rc, { status }),
    onSuccess: (r) => refresh(r),
    onError: (e) => notifyError("No se pudo actualizar el control", errorText(e)),
  });
  const dropControl = useMutation({
    mutationFn: ({ id, rc }: { id: number; rc: number }) => removeRiskControl(id, rc),
    onSuccess: (r) => { refresh(r); notifySuccess("Control quitado del plan"); },
    onError: (e) => notifyError("No se pudo quitar el control", errorText(e)),
  });
  const accept = useMutation({
    mutationFn: ({ id, justification }: { id: number; justification: string }) => acceptRisk(id, justification),
    onSuccess: (r) => { refresh(r); notifySuccess("Riesgo aceptado", "La decisión queda registrada con su justificación."); },
    onError: (e) => notifyError("No se pudo aceptar el riesgo", errorText(e)),
  });

  async function handleAccept(risk: RiskItem) {
    const justification = await askReason({
      title: `¿Aceptar «${risk.title}»?`,
      text: "Aceptar un riesgo es una decisión de dirección. Explica por qué se asume.",
      placeholder: "Por ejemplo: el costo del control supera el impacto esperado.",
      confirmText: "Aceptar riesgo",
      minLength: 20,
      maxLength: 2000,
    });
    if (justification) accept.mutate({ id: risk.id, justification });
  }

  const planned = new Set(risk.controls.map((c) => c.control_id));
  const available = (soaQuery.data?.controls ?? []).filter((c) => c.applicability === "applicable" && !planned.has(c.control_id));

  return (
    <section className={styles.detalle} aria-label={`Tratamiento de ${risk.title}`}>
      {risk.status === "accepted" ? (
        <p className="muted-small">
          Aceptado el {fecha(risk.accepted_at)}. Justificación: {risk.acceptance_justification}
        </p>
      ) : null}

      {risk.description ? <p className="m-0">{risk.description}</p> : null}

      <div className="form-grid form-grid--2">
        {([["Probabilidad", "likelihood"], ["Impacto", "impact"]] as const).map(([label, factor]) => (
          <label className="form-field" key={factor}>
            <span className="form-label">{label} (1 a 5)</span>
            <select className="input" disabled={saveFactors.isPending} value={risk[factor]}
              onChange={(e) => saveFactors.mutate({ likelihood: risk.likelihood, impact: risk.impact, [factor]: Number(e.target.value) })}>
              {LEVELS.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
        ))}
      </div>

      <div className="form-grid form-grid--3">
        <label className="form-field">
          <span className="form-label">Tratamiento</span>
          <select className="input" disabled={!isAdmin || risk.status === "accepted" || saveTreatment.isPending}
            value={risk.treatment && risk.treatment !== "accept" ? risk.treatment : ""}
            onChange={(e) => saveTreatment.mutate({ id: risk.id, changes: { treatment: e.target.value || null } })}>
            <option value="">{risk.treatment === "accept" ? "Aceptar" : "Sin decidir"}</option>
            {EDITABLE_TREATMENTS.map((t) => <option key={t} value={t}>{TREATMENT_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">Estado</span>
          <select className="input" disabled={saveTreatment.isPending || (risk.status === "accepted" && !isAdmin)}
            value={risk.status}
            onChange={(e) => saveTreatment.mutate({ id: risk.id, changes: { status: e.target.value } })}>
            {risk.status === "accepted" ? <option value="accepted">Aceptado</option> : null}
            {EDITABLE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">Próxima revisión</span>
          <input className="input" type="date" value={risk.review_date ?? ""} disabled={saveTreatment.isPending}
            onChange={(e) => saveTreatment.mutate({ id: risk.id, changes: { review_date: e.target.value || null } })} />
        </label>
      </div>

      <h3 className="m-0 text-base">Controles del plan</h3>
      {risk.controls.length === 0 ? (
        <p className="muted-small">Sin controles. Un riesgo se cierra cuando al menos uno está implementado.</p>
      ) : (
        <ul className="catalog-list">
          {risk.controls.map((c) => (
            <li key={c.id}>
              <span className="chip__code">{c.control_code}</span>
              <span>{c.control_title}{c.due_date ? ` · hasta el ${fechaCorta(c.due_date)}` : ""}</span>
              {isAdmin ? (
                <>
                  <select className="input input--xs" aria-label={`Estado de ${c.control_code}`} value={c.status}
                    onChange={(e) => changeControl.mutate({ id: risk.id, rc: c.id, status: e.target.value as RiskControlStatus })}>
                    {(Object.keys(CONTROL_STATUS_LABEL) as RiskControlStatus[]).map((s) => <option key={s} value={s}>{CONTROL_STATUS_LABEL[s]}</option>)}
                  </select>
                  <Button variant="ghost" className="button-sm" aria-label={`Quitar ${c.control_code}`}
                    onClick={() => dropControl.mutate({ id: risk.id, rc: c.id })}>Quitar</Button>
                </>
              ) : <span className="catalog-list__tag">{CONTROL_STATUS_LABEL[c.status]}</span>}
            </li>
          ))}
        </ul>
      )}

      {isAdmin ? (
        soaQuery.isError ? (
          <p className="muted-small" role="alert">No se pudo cargar el catálogo de controles de este cliente.</p>
        ) : (
          <div className="form-grid form-grid--3">
            <label className="form-field">
              <span className="form-label">Control del SGSI</span>
              <select className="input" value={newControl.control_id} disabled={soaQuery.isPending}
                onChange={(e) => setNewControl({ ...newControl, control_id: Number(e.target.value) })}>
                <option value={0} disabled>{soaQuery.isPending ? "Cargando controles…" : available.length ? "Elige un control" : "No quedan controles aplicables"}</option>
                {available.map((c) => <option key={c.control_id} value={c.control_id}>{c.code} · {c.title}</option>)}
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">Fecha comprometida</span>
              <input className="input" type="date" value={newControl.due_date} onChange={(e) => setNewControl({ ...newControl, due_date: e.target.value })} />
            </label>
            <Button variant="secondary" className="self-end" disabled={!newControl.control_id} loading={addControl.isPending}
              onClick={() => addControl.mutate(risk.id)}>Agregar control</Button>
          </div>
        )
      ) : null}

      {isAdmin && risk.status !== "accepted" && risk.status !== "closed" ? (
        <footer className="form-card__foot">
          <p className="muted-small">Aceptar el riesgo lo deja tal como está, con la justificación registrada.</p>
          <Button variant="outline" loading={accept.isPending} onClick={() => void handleAccept(risk)}>Aceptar riesgo</Button>
        </footer>
      ) : null}
    </section>
  );
}
