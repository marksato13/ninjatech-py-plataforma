"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, FileCheck2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { changeDelivery, getDelivery, type Change, type Content, type Delivery, type Profile } from "@/lib/api/delivery";
import { confirmAction, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { clasificarFallo } from "./estado-detalle";
import { EvidenceList, names, RevisionDetail, selection } from "./delivery-evidence";
import s from "./delivery.module.css";

type Props = { order: number; project: number; editable: boolean };

function unavailable(error: unknown) {
  return error && clasificarFallo(error) !== "conexion";
}

function message(error: unknown) {
  if (error instanceof ApiError && [400, 409, 422].includes(error.status)) return error.message;
  return "No se pudo guardar. Revisa la conexión y vuelve a intentarlo.";
}

export function DeliveryPanel({ order, project, editable }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const cache = useQueryClient();
  const key = QK.orderDelivery(order, project);
  const query = useQuery({
    queryKey: key, queryFn: ({ signal }) => getDelivery(order, project, signal),
    enabled: open, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const save = useMutation({
    mutationFn: (input: Change) => changeDelivery(order, project, input),
    onSuccess: (data, input) => {
      cache.setQueryData(key, data);
      void notifySuccess("content" in input ? "Versión guardada" : "Expediente aprobado");
    },
  });
  const blocked = unavailable(query.error) || unavailable(save.error);
  return (
    <div className={s.panel}>
      <button type="button" className="button button-secondary" aria-expanded={open} aria-controls={id}
        disabled={save.isPending} onClick={() => setOpen(!open)}>
        <ClipboardCheck size={17} aria-hidden="true" /> {open ? "Ocultar expediente" : "Expediente de entrega"}
      </button>
      <div id={id} hidden={!open}>
        {blocked ? <ErrorState>Este expediente ya no está disponible para tu perfil.</ErrorState> : <>
          {query.isError && <ErrorState onRetry={() => void query.refetch()} retrying={query.isFetching}>
            {query.error instanceof ApiError && query.error.status === 409 ? query.error.message :
              query.data ? "No se pudo actualizar. Conservamos la última lectura." : "No se pudo cargar el expediente."}
          </ErrorState>}
          {query.isLoading && <LoadingState>Cargando expediente…</LoadingState>}
          {query.data && <Editor key={query.data.history[0]?.revision ?? 0} data={query.data}
            project={project} editable={editable && query.data.can_edit} busy={save.isPending || query.isFetching}
            error={save.error} submit={save.mutate} reload={() => { save.reset(); void query.refetch(); }} />}
        </>}
      </div>
    </div>
  );
}

function Editor({ data, project, editable, busy, error, submit, reload }: {
  data: Delivery; project: number; editable: boolean; busy: boolean; error: Error | null;
  submit: (input: Change) => void; reload: () => void;
}) {
  const current = data.history[0];
  const [base, setBase] = useState(Boolean(current?.approved_at));
  const [value, setValue] = useState<Content>(current?.content ?? {
    profile: "web", scope: data.scope, artifact: "", support: false, window_id: null, deployment_id: null, evidence: [],
  });
  const [dirty, setDirty] = useState(false);
  // La API cuenta caracteres Unicode. El maxlength nativo contaría doble algunos símbolos.
  const scopeTooLong = value.scope.length > 32_000 && Array.from(value.scope).length > 32_000;
  function update(patch: Partial<Content>) {
    setValue({ ...value, ...patch });
    setDirty(true);
    setBase(Boolean(current?.approved_at));
  }
  const status = !current ? "Sin versiones" : data.stale ? "Requiere revisión" :
    current.approved_at ? "Aprobado" : data.issues.length ? "En preparación" : "Listo para revisión";
  async function approve() {
    if (await confirmAction({
      title: "¿Aprobar la versión " + current.revision + "?",
      text: "Confirmas las evidencias y las excepciones justificadas. Esta acción solo registra la revisión documental.",
      confirmText: "Aprobar expediente",
    })) submit({ revision: current.revision });
  }
  return (
    <div className={s.editor}>
      <div className={s.bar}>
        <h4>{data.service}</h4>
        <strong className={s.status}>{current && "v" + current.revision + " · "}{status}</strong>
      </div>
      <p>{data.project} · Cotización {data.quote} v{data.quote_version}
        {data.plan_revision ? " · Plan v" + data.plan_revision : " · Sin plan aprobado"}</p>
      <p>El expediente registra la entrega. No ejecuta cambios en los equipos.</p>
      {current && <RevisionDetail project={project} row={current} />}
      {data.issues.length > 0 && <div className={s.notice} role="status">
        <strong>Pendientes de la versión guardada</strong>
        {data.issues.map((issue) => <p key={issue}>{issue}</p>)}
      </div>}
      {error && <ErrorState>{message(error)}</ErrorState>}
      <div className={s.bar}>
        <Link href={"/dashboard/projects/" + project + "?tab=docs"} target="_blank" rel="noopener noreferrer" title="Abrir documentos en otra pestaña">Ver documentos del proyecto</Link>
        <button type="button" className="button button-ghost" disabled={busy} onClick={reload}>Actualizar evidencias</button>
      </div>
      {!editable && !current && <EmptyState icon={ClipboardCheck} title="Sin expediente guardado" />}
      {editable && <>
        {data.can_approve && !dirty && <button className="button button-primary" type="button"
          disabled={busy} onClick={approve}><FileCheck2 size={18} aria-hidden="true" /> Aprobar expediente</button>}
        {!data.can_approve && current && !current.approved_at && !data.issues.length &&
          <p role="status">Otra persona con permisos de edición debe aprobar esta versión.</p>}
        <form onSubmit={(event) => {
          event.preventDefault();
          if (busy || scopeTooLong) return;
          submit({ revision: current?.revision ?? 0, was_approved: dirty ? base : Boolean(current?.approved_at),
            content: { ...value, evidence: selection(data, value) } });
        }}>
          <fieldset disabled={busy} className={s.fields}>
            <legend>{current ? "Preparar otra versión" : "Preparar la entrega"}</legend>
            <div className={s.grid}>
              <label>Perfil de entrega
                <select value={value.profile} onChange={(e) => update({ profile: e.target.value as Profile })}>
                  {Object.entries(names).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </label>
              <label>Versión del artefacto
                <input required maxLength={60} value={value.artifact} onChange={(e) => update({ artifact: e.target.value })} />
              </label>
            </div>
            <label>Alcance de la entrega
              <textarea rows={4} required minLength={5} aria-invalid={scopeTooLong} value={value.scope} onChange={(e) => update({ scope: e.target.value })} />
              {scopeTooLong && <span role="alert">El alcance admite hasta 32 000 caracteres.</span>}
            </label>
            <label className={s.check}><input type="checkbox" checked={value.support}
              onChange={(e) => update({ support: e.target.checked })} /> Incluye soporte y acuerdo de servicio</label>
            <div className={s.grid}>
              {data.windows ? <label>Ventana autorizada {value.profile === "web" ? "(opcional)" : "(para aprobar)"}
                <select value={value.window_id ?? ""} onChange={(e) => update({ window_id: Number(e.target.value) || null })}>
                  <option value="">Sin vincular</option>
                  {data.windows.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
                  {value.window_id && !data.windows.some((w) => w.id === value.window_id) &&
                    <option disabled value={value.window_id}>Sin vigencia. Elige otra.</option>}
                </select>
              </label> : value.profile !== "web" && <p>Se necesita acceso a Ventanas para completar la entrega.</p>}
              {data.deployments && <label>Despliegue verificado (opcional)
                <select value={value.deployment_id ?? ""} onChange={(e) => update({ deployment_id: Number(e.target.value) || null })}>
                  <option value="">Sin vincular</option>
                  {data.deployments.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  {value.deployment_id && !data.deployments.some((d) => d.id === value.deployment_id) &&
                    <option disabled value={value.deployment_id}>Sin vigencia. Elige otro.</option>}
                </select>
              </label>}
            </div>
            {!data.documents.length && <EmptyState icon={FileCheck2} title="Aún no hay documentos verificados"
              description="Guarda un borrador. Para aprobar, activa y verifica las evidencias en el proyecto." />}
            <EvidenceList data={data} value={value} update={(evidence) => update({ evidence })} />
            {current?.approved_at && <p>Al guardar otra versión, la firma anterior quedará en el historial. La nueva versión requerirá otra aprobación.</p>}
            <button className="button button-primary" disabled={busy || scopeTooLong || (!!current && !dirty && !data.stale)} type="submit">
              {busy ? "Procesando…" : current ? "Guardar nueva versión" : "Guardar borrador"}
            </button>
          </fieldset>
        </form>
      </>}
      {data.history.length > 1 && <section className={s.list}>
        <h4>Versiones anteriores</h4>
        {data.history.slice(1).map((row) => <RevisionDetail project={project} key={row.revision} row={row} />)}
      </section>}
    </div>
  );
}
