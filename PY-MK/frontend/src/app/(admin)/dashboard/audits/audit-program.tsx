"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getUsers } from "@/lib/api";
import {
  PROGRAM_RESULTS,
  addProgramItem,
  getAuditProgram,
  getCobitObjectives,
  removeProgramItem,
  updateProgramItem,
  type Audit,
  type ProgramItem,
  type ProgramResult,
  type ProgramSummary,
} from "@/lib/api/audits";
import { QK } from "@/lib/query-keys";

// 26-P2. El valor que viaja al backend se queda en inglés; solo cambia lo que se lee.
export const resultLabels: Record<ProgramResult, string> = {
  not_tested: "Sin probar",
  effective: "Efectivo",
  partially_effective: "Parcialmente efectivo",
  ineffective: "No efectivo",
};
const MATURITY = [0, 1, 2, 3, 4, 5];

function errorText(error: unknown) {
  return error instanceof Error ? error.message : undefined;
}

type Props = { audit: Audit; viewerId: number; isAdmin: boolean };

export function AuditProgram({ audit, viewerId, isAdmin }: Props) {
  const queryClient = useQueryClient();
  const buildsProgram = isAdmin || audit.lead_auditor_id === viewerId;
  const closed = audit.status === "closed";
  const [draft, setDraft] = useState({ objective_code: "", procedure: "", assigned_to: "" });

  const program = useQuery({ queryKey: QK.auditProgram(audit.id), queryFn: () => getAuditProgram(audit.id), retry: false });
  const objectives = useQuery({
    queryKey: QK.cobitObjectives(),
    queryFn: getCobitObjectives,
    enabled: buildsProgram && !closed,
    staleTime: Infinity,
  });
  // Solo administración lista usuarios; el auditor líder colaborador deja la prueba sin asignar o a sí mismo.
  const users = useQuery({ queryKey: QK.users(), queryFn: getUsers, enabled: isAdmin && !closed });
  const team = (users.data ?? []).filter(u => u.is_active && ["super_admin", "admin", "collaborator"].includes(u.role_code));

  const store = (summary: ProgramSummary) => queryClient.setQueryData(QK.auditProgram(audit.id), summary);

  const add = useMutation({
    mutationFn: () => addProgramItem(audit.id, {
      objective_code: draft.objective_code,
      procedure: draft.procedure,
      assigned_to: draft.assigned_to ? Number(draft.assigned_to) : null,
    }),
    onSuccess: (summary) => { store(summary); setDraft({ objective_code: "", procedure: "", assigned_to: "" }); notifySuccess("Prueba agregada al programa"); },
    onError: (e) => notifyError("No se pudo agregar la prueba", errorText(e)),
  });
  const update = useMutation({
    mutationFn: ({ item, changes }: { item: ProgramItem; changes: Parameters<typeof updateProgramItem>[2] }) =>
      updateProgramItem(audit.id, item.id, changes),
    onSuccess: store,
    onError: (e) => notifyError("No se pudo guardar la prueba", errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (item: ProgramItem) => removeProgramItem(audit.id, item.id),
    onSuccess: (summary) => { store(summary); notifySuccess("Prueba quitada del programa"); },
    onError: (e) => notifyError("No se pudo quitar la prueba", errorText(e)),
  });

  if (program.isPending) return <p className="muted-small" role="status">Cargando el programa…</p>;
  if (program.isError) return (
    <div className="state-panel panel-actions items-center" role="alert">
      No se pudo cargar el programa de trabajo.
      <Button variant="secondary" onClick={() => void program.refetch()}>Reintentar</Button>
    </div>
  );

  const summary = program.data;
  const canRecord = (item: ProgramItem) => !closed && (buildsProgram || item.assigned_to === viewerId);

  return (
    <section className="page-stack" aria-label={`Programa de trabajo de ${audit.code}`}>
      <header className="form-card__head">
        <h3>Programa de trabajo · {audit.code}</h3>
        <p role="status">
          {summary.total === 0
            ? "Aún no hay pruebas en el programa."
            : `${summary.tested} de ${summary.total} pruebas con resultado (${summary.progress_percentage} %).`}
          {closed ? " La auditoría está cerrada: el programa es de solo lectura." : ""}
        </p>
      </header>

      {summary.items.length > 0 && (
        <div className="data-table">
          <table aria-label={`Pruebas de ${audit.code}`}>
            <thead><tr>
              <th scope="col">Objetivo</th>
              <th scope="col">Procedimiento</th>
              <th scope="col">Auditor</th>
              <th scope="col">Resultado</th>
              <th scope="col">Madurez</th>
              <th scope="col"><span className="sr-only">Acciones</span></th>
            </tr></thead>
            <tbody>
              {summary.items.map(item => (
                <tr key={item.id}>
                  <td><strong>{item.objective_code}</strong><div className="muted-small">{item.objective_title}</div></td>
                  <td data-label="Procedimiento">{item.procedure}</td>
                  <td data-label="Auditor">{item.assigned_to_name ?? <span className="muted-small">Sin asignar</span>}</td>
                  <td data-label="Resultado">
                    {canRecord(item) ? (
                      <select className="input input--xs" aria-label={`Resultado de ${item.objective_code}`} value={item.result}
                        disabled={update.isPending}
                        onChange={e => update.mutate({ item, changes: { result: e.target.value as ProgramResult } })}>
                        {PROGRAM_RESULTS.map(r => <option key={r} value={r}>{resultLabels[r]}</option>)}
                      </select>
                    ) : resultLabels[item.result]}
                  </td>
                  <td data-label="Madurez">
                    {canRecord(item) ? (
                      <select className="input input--xs" aria-label={`Madurez de ${item.objective_code}`}
                        value={item.maturity_level ?? ""} disabled={update.isPending}
                        onChange={e => update.mutate({ item, changes: { maturity_level: e.target.value === "" ? null : Number(e.target.value) } })}>
                        <option value="">—</option>
                        {MATURITY.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                    ) : (item.maturity_level ?? "—")}
                  </td>
                  <td>
                    {buildsProgram && !closed && item.result === "not_tested" && (
                      <Button variant="ghost" className="button-sm" aria-label={`Quitar la prueba de ${item.objective_code}`}
                        disabled={remove.isPending} onClick={() => remove.mutate(item)}>Quitar</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {buildsProgram && !closed && (
        <form className="form-grid form-grid--2" onSubmit={e => { e.preventDefault(); if (draft.objective_code && draft.procedure.trim().length >= 10) add.mutate(); }}>
          <label className="form-field">
            <span className="form-label">Objetivo COBIT 2019</span>
            <select className="input" required value={draft.objective_code} disabled={!objectives.isSuccess}
              onChange={e => setDraft({ ...draft, objective_code: e.target.value })}>
              <option value="" disabled>{objectives.isError ? "No se pudo cargar el catálogo" : "Elige un objetivo"}</option>
              {(objectives.data ?? []).map(o => <option key={o.code} value={o.code}>{o.code} · {o.title}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">Procedimiento de prueba</span>
            <input className="input" required minLength={10} placeholder="Qué se revisa y con qué evidencia"
              value={draft.procedure} onChange={e => setDraft({ ...draft, procedure: e.target.value })} />
          </label>
          <label className="form-field">
            <span className="form-label">Auditor asignado</span>
            <select className="input" value={draft.assigned_to} onChange={e => setDraft({ ...draft, assigned_to: e.target.value })}>
              <option value="">Sin asignar</option>
              {!isAdmin && <option value={viewerId}>Yo</option>}
              {team.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </label>
          <Button type="submit" variant="secondary" loading={add.isPending}
            disabled={!draft.objective_code || draft.procedure.trim().length < 10}>Agregar prueba</Button>
        </form>
      )}
    </section>
  );
}
