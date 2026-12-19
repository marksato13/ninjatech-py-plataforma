"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { riskTone } from "@/components/ui/severity";
import { fecha } from "@/components/portal/etiquetas";
import { askReason, notifyError, notifySuccess } from "@/lib/alerts";
import {
  acceptRisk,
  addRiskControl,
  getRisks,
  removeRiskControl,
  updateRiskControl,
  updateRiskTreatment,
  type RiskControlStatus,
  type RiskItem,
  type RiskTreatmentChanges,
} from "@/lib/api";
import { getComplianceSoa } from "@/lib/api/compliance";
import { QK } from "@/lib/query-keys";

// 25-P3. El valor que viaja al backend se queda en inglés; solo cambia lo que se lee.
const TREATMENT_LABEL: Record<string, string> = {
  mitigate: "Mitigar", transfer: "Transferir", avoid: "Evitar", accept: "Aceptar",
};
const STATUS_LABEL: Record<string, string> = {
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

type Props = { clientId: number; isAdmin: boolean };

export function RiskTreatment({ clientId, isAdmin }: Props) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [newControl, setNewControl] = useState({ control_id: 0, due_date: "" });

  const risksQuery = useQuery({ queryKey: QK.risks(clientId), queryFn: () => getRisks(clientId) });
  const soaQuery = useQuery({
    queryKey: QK.complianceSoa(clientId),
    queryFn: () => getComplianceSoa(clientId),
    enabled: isAdmin && selectedId !== null,
    retry: false,
  });
  const risks = risksQuery.data ?? [];
  const selected = risks.find((r) => r.id === selectedId) ?? null;

  const refresh = (updated?: RiskItem) => {
    if (updated) {
      queryClient.setQueryData<RiskItem[]>(QK.risks(clientId), (old) => old?.map((r) => (r.id === updated.id ? updated : r)));
    }
    queryClient.invalidateQueries({ queryKey: QK.risks(clientId) });
    queryClient.invalidateQueries({ queryKey: QK.riskHeatmap(clientId) });
    queryClient.invalidateQueries({ queryKey: QK.riskHeatmap(undefined) });
  };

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

  const planned = new Set(selected?.controls.map((c) => c.control_id) ?? []);
  const available = (soaQuery.data?.controls ?? []).filter((c) => c.applicability === "applicable" && !planned.has(c.control_id));

  return (
    <article className="panel">
      <header className="form-card__head">
        <h3>Registro y tratamiento</h3>
        <p>Qué se hace con cada riesgo, con qué controles del SGSI y hasta cuándo.</p>
      </header>

      {risksQuery.isPending ? <p className="muted-small" role="status">Cargando riesgos…</p> : risksQuery.isError ? (
        <div className="stack-row" role="alert">
          No se pudieron cargar los riesgos.
          <Button variant="secondary" onClick={() => void risksQuery.refetch()}>Reintentar</Button>
        </div>
      ) : risks.length === 0 ? (
        <div className="empty-state">Este cliente todavía no tiene riesgos registrados.</div>
      ) : (
        <div className="table-like">
          <div className="table-row table-head" style={{ gridTemplateColumns: "2fr 1fr 1fr 1fr 1.4fr 90px" }}>
            <span>Riesgo</span><span>Inherente</span><span>Tratamiento</span><span>Estado</span><span>Avisos</span><span />
          </div>
          {risks.map((risk) => (
            <div className="table-row items-center" key={risk.id} style={{ gridTemplateColumns: "2fr 1fr 1fr 1fr 1.4fr 90px" }}>
              <span style={{ fontWeight: 600 }}>{risk.title}</span>
              <span><SeverityBadge tone={riskTone(risk.inherent_score)}>{risk.inherent_score}</SeverityBadge></span>
              <span>{risk.treatment ? TREATMENT_LABEL[risk.treatment] ?? risk.treatment : "Sin decidir"}</span>
              <span>{STATUS_LABEL[risk.status] ?? risk.status}</span>
              <span className="muted-small">
                {risk.review_overdue ? <span style={{ color: "var(--danger)", display: "block" }}>Revisión vencida el {fecha(risk.review_date)}</span> : null}
                {risk.inconsistencies.map((p) => <span key={p} style={{ color: "var(--danger)", display: "block" }}>{p}</span>)}
                {!risk.review_overdue && risk.inconsistencies.length === 0 ? "—" : null}
              </span>
              <span>
                <Button variant="secondary" className="button-sm" aria-expanded={selectedId === risk.id}
                  onClick={() => setSelectedId(selectedId === risk.id ? null : risk.id)}>
                  {selectedId === risk.id ? "Cerrar" : "Tratar"}
                </Button>
              </span>
            </div>
          ))}
        </div>
      )}

      {selected ? (
        <section className="form-card" style={{ marginTop: 16 }} aria-label={`Tratamiento de ${selected.title}`}>
          <h4 style={{ margin: 0 }}>{selected.title}</h4>

          {selected.status === "accepted" ? (
            <p className="muted-small">
              Aceptado el {fecha(selected.accepted_at)}. Justificación: {selected.acceptance_justification}
            </p>
          ) : null}

          <div className="form-grid form-grid--3">
            <label className="form-field">
              <span className="form-label">Tratamiento</span>
              <select className="input" disabled={!isAdmin || selected.status === "accepted" || saveTreatment.isPending}
                value={selected.treatment && selected.treatment !== "accept" ? selected.treatment : ""}
                onChange={(e) => saveTreatment.mutate({ id: selected.id, changes: { treatment: e.target.value || null } })}>
                <option value="">{selected.treatment === "accept" ? "Aceptar" : "Sin decidir"}</option>
                {EDITABLE_TREATMENTS.map((t) => <option key={t} value={t}>{TREATMENT_LABEL[t]}</option>)}
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">Estado</span>
              <select className="input" disabled={saveTreatment.isPending || (selected.status === "accepted" && !isAdmin)}
                value={selected.status}
                onChange={(e) => saveTreatment.mutate({ id: selected.id, changes: { status: e.target.value } })}>
                {selected.status === "accepted" ? <option value="accepted">Aceptado</option> : null}
                {EDITABLE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">Próxima revisión</span>
              <input className="input" type="date" value={selected.review_date ?? ""} disabled={saveTreatment.isPending}
                onChange={(e) => saveTreatment.mutate({ id: selected.id, changes: { review_date: e.target.value || null } })} />
            </label>
          </div>

          <h4 style={{ marginBottom: 0 }}>Controles del plan</h4>
          {selected.controls.length === 0 ? (
            <p className="muted-small">Sin controles. Un riesgo se cierra cuando al menos uno está implementado.</p>
          ) : (
            <ul className="catalog-list">
              {selected.controls.map((c) => (
                <li key={c.id}>
                  <span className="chip__code">{c.control_code}</span>
                  <span>{c.control_title}{c.due_date ? ` · hasta el ${fecha(c.due_date)}` : ""}</span>
                  {isAdmin ? (
                    <>
                      <select className="input input--xs" aria-label={`Estado de ${c.control_code}`} value={c.status}
                        onChange={(e) => changeControl.mutate({ id: selected.id, rc: c.id, status: e.target.value as RiskControlStatus })}>
                        {(Object.keys(CONTROL_STATUS_LABEL) as RiskControlStatus[]).map((s) => <option key={s} value={s}>{CONTROL_STATUS_LABEL[s]}</option>)}
                      </select>
                      <Button variant="ghost" className="button-sm" aria-label={`Quitar ${c.control_code}`}
                        onClick={() => dropControl.mutate({ id: selected.id, rc: c.id })}>Quitar</Button>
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
                <Button variant="secondary" disabled={!newControl.control_id} loading={addControl.isPending}
                  onClick={() => addControl.mutate(selected.id)}>Agregar control</Button>
              </div>
            )
          ) : null}

          {isAdmin && selected.status !== "accepted" && selected.status !== "closed" ? (
            <footer className="form-card__foot">
              <p className="muted-small">Aceptar el riesgo lo deja tal como está, con la justificación registrada.</p>
              <Button variant="outline" loading={accept.isPending} onClick={() => void handleAccept(selected)}>Aceptar riesgo</Button>
            </footer>
          ) : null}
        </section>
      ) : null}
    </article>
  );
}
