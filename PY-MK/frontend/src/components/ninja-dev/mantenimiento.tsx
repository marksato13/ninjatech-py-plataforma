"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { fechaHora } from "@/components/portal/etiquetas";
import { diaDeLima } from "@/components/ordenes/etiquetas";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { getMaintenance, saveMaintenance, type MaintenancePolicy, type MaintenanceReport } from "@/lib/api/maintenance";
import { MaintenanceForm } from "./mantenimiento-form";
import { duration, downloadReport, priority, PLANS, terms, SLA, scope } from "./mantenimiento-datos";
import s from "./mantenimiento.module.css";

function denied(e: unknown) {
  return e instanceof ApiError && [401, 403, 404].includes(e.status);
}

export function Mantenimiento({ systemId }: { systemId: number }) {
  const [month, selectMonth] = useState(() => diaDeLima().slice(0, 7));
  const [draft, setDraft] = useState<Pick<MaintenanceReport, "policy" | "revision"> | null>(null);
  const client = useQueryClient();
  const valid = /^20\d\d-(0[1-9]|1[0-2])$/.test(month);
  const key = QK.maintenance(systemId, month);
  const query = useQuery({ queryKey: key, queryFn: () => getMaintenance(systemId, month), retry: false, enabled: valid });
  const save = useMutation({
    mutationFn: ({ revision, policy }: { revision: number; policy: MaintenancePolicy }) =>
      saveMaintenance(systemId, month, revision, policy),
    onSuccess(report) {
      client.setQueryData(key, report);
      setDraft(null);
    },
    onError(e) {
      if (e instanceof ApiError && e.status === 409) void query.refetch();
    },
  });
  if (denied(query.error) || denied(save.error)) return null;
  const data = valid ? query.data : undefined;
  const policy = data?.policy;
  return (
    <section className={s.panel + " panel"} aria-label="Mantenimiento y SLA">
      <div className={s.bar}>
        <h3 className="flex items-center gap-2"><CalendarClock size={21} aria-hidden />Mantenimiento y SLA</h3>
        <label className={s.field}>Mes de atención
          <input type="month" value={month} min="2000-01" max="2099-12" disabled={!!draft || save.isPending}
            onChange={(e) => { save.reset(); selectMonth(e.target.value); }} />
        </label>
      </div>
      <p className="muted-small">Acuerdo mensual independiente del plan del sistema. La primera respuesta del equipo se mide de lunes a viernes, de 9 a 17 h en Lima, excepto los días excluidos.</p>
      {!valid ? <ErrorState>Elige un mes entre 2000 y 2099.</ErrorState> : query.isPending ?
        <LoadingState>Consultando tickets y horas…</LoadingState> : query.isError ?
          <ErrorState onRetry={() => void query.refetch()} retrying={query.isFetching}>
            {data ? "No se pudo actualizar. Se conserva el informe anterior." : "No se pudo cargar el informe del mes."}
          </ErrorState> : null}
      {data && <>
        <div className={s.bar}>
          <strong>{policy ? PLANS[policy.plan] + " · " + policy.included_hours + " h · Versión " + data.revision : "Sin acuerdo para este mes"}</strong>
          <div className={s.actions}>
            <Button variant="secondary" onClick={() => downloadReport(systemId, data)}><Download size={16} aria-hidden /> Descargar CSV</Button>
            {data.can_edit && !draft && <Button onClick={() => { save.reset(); setDraft(data); }}>
              {policy ? "Editar acuerdo" : "Definir acuerdo"}
            </Button>}
          </div>
        </div>
        {policy ? <>
          <p>{terms(policy)}. El saldo vence al finalizar el mes. No se generan cargos automáticos.</p>
          <p className="muted-small">Primera respuesta por prioridad · Crítica {policy.critical} h · Alta {policy.high} h · Media {policy.medium} h · Baja {policy.low} h</p>
        </> : <p>Las horas registradas quedan fuera de la bolsa hasta confirmar un acuerdo.</p>}
        {draft && data.can_edit && <MaintenanceForm month={month} initial={draft.policy} revision={draft.revision}
          stale={draft.revision !== data.revision} saving={save.isPending}
          save={(revision, policy) => save.mutate({ revision, policy })}
          error={save.isError ? save.error instanceof ApiError ? save.error.message : "No se pudo guardar. Revisa la conexión." : undefined}
          cancel={() => { setDraft(null); save.reset(); }} />}
        <dl className={s.metrics}>
          <div><dt>Consumidas</dt><dd>{duration(data.used_minutes)}</dd></div>
          <div><dt>Disponibles</dt><dd>{duration(data.remaining_minutes)}</dd></div>
          <div><dt>Exceso por revisar</dt><dd>{duration(data.excess_minutes)}</dd></div>
          <div><dt>Fuera de la bolsa</dt><dd>{duration(data.excluded_minutes)}</dd></div>
        </dl>
        <p className="muted-small">Solo cuentan las horas registradas en tareas vinculadas a estos tickets. La primera respuesta se evalúa en el mes de apertura.</p>
        {data.tickets.length === 0 ? <p>Sin tickets abiertos ni horas vinculadas en el mes seleccionado.</p> :
          <ul className={s.tickets}>{data.tickets.map((t) => <li key={t.id}>
            <div><strong>#{t.id} · {t.title}</strong><span>{scope(t)} · {priority(t.priority)}</span><span>{duration(t.minutes)} {t.counted ? "de la bolsa" : "sin descontar"}</span></div>
            <div><span>Apertura · {fechaHora(t.opened_at)}</span><span>Plazo · {t.due_at ? fechaHora(t.due_at) : "No aplica"}</span>
              <span>Respuesta · {t.first_response_at ? fechaHora(t.first_response_at) : "Pendiente"}</span></div>
            <div><span className="badge">{SLA[t.sla]}</span></div>
          </li>)}</ul>}
      </>}
    </section>
  );
}
