"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, ChevronDown } from "lucide-react";
import { getStoredUser } from "@/lib/auth";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { notifySuccess } from "@/lib/alerts";
import {
  getEstimate, suggestHours, updateEstimate, type Draft, type Proposal, type Review, type Version,
} from "@/lib/api/estimates";
import { EstimateEditor, kinds } from "./estimate-editor";
import { PaymentPlan } from "./estimate-plan";
import { estimateAccess, money } from "./estimate-math";
import css from "./estimate.module.css";

const labels = { draft: "Borrador", submitted: "En revisión", approved: "Aprobada", rejected: "Devuelta" };

function HoursForm({ projectId }: { projectId: number }) {
  const [role, setRole] = useState("");
  const [hours, setHours] = useState("");
  const save = useMutation({
    mutationFn: () => suggestHours(projectId, { role, hours }),
    onSuccess: () => notifySuccess("Propuesta de horas guardada"),
  });
  return <form className={css.block} onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <p>Si vuelves a proponer horas para el mismo rol, se actualiza tu propuesta.</p>
    <div className={css.row}>
      <label>Rol<input required minLength={2} maxLength={100} value={role} onChange={e => setRole(e.target.value)} /></label>
      <label>Horas<input type="number" required min="0.01" max="999999.99" step="0.01" value={hours}
        onChange={e => setHours(e.target.value)} /></label>
      <button className="button button-primary" disabled={save.isPending}>Proponer horas</button>
    </div>
    {save.error && <p role="alert">{save.error.message}</p>}
  </form>;
}

function Summary({ item }: { item: Version }) {
  return <div className={css.item}>
    <div className={css.actions}>
      <strong>Versión {item.version} · {labels[item.status]}</strong>
      <span>Único · {money(item.one_time, item.currency)}</span>
      <span>Mensual · {money(item.monthly, item.currency)}</span>
    </div>
    {item.items.map((line, i) => <div key={i} className={css.detail}>
      <strong>{kinds[line.kind]} · {line.role}</strong>
      <span>{line.hours} {line.kind === "labor" ? "h" : "un."} × {money(line.unit_cost, item.currency)}
        {" · "}{line.risk_percent} % de riesgo · {line.recurring ? "Mensual" : "Único"}</span>
    </div>)}
  </div>;
}

function AdminEstimate({ projectId, userId, editable }: { projectId: number; userId: number; editable: boolean }) {
  const qc = useQueryClient();
  const key = QK.projectEstimate(projectId, userId);
  const [editing, setEditing] = useState(false);
  const query = useQuery({
    queryKey: key, queryFn: () => getEstimate(projectId), retry: false, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const save = useMutation({
    mutationFn: (change: Draft | Proposal | Review) => updateEstimate(projectId, change),
    onSuccess: (next, change) => {
      qc.setQueryData(key, next);
      setEditing(false);
      if ("installments" in change) {
        for (const queryKey of [QK.paymentMilestones(projectId), QK.cobros(), QK.clientPayments()]) {
          void qc.invalidateQueries({ queryKey });
        }
        notifySuccess("Hitos publicados en el portal");
      } else notifySuccess("Estimación actualizada");
    },
  });
  const data = query.data;
  if (query.error instanceof ApiError && [403, 404].includes(query.error.status)) {
    return <p role="status">Estimación privada, sin acceso en este proyecto.</p>;
  }
  if (query.error) return <p role="alert">No se pudo cargar la estimación. <button className="button button-secondary"
    onClick={() => void query.refetch()}>Reintentar</button></p>;
  if (!data || query.isFetching) return <p role="status">Consultando estimación…</p>;
  const [current, ...previous] = data.versions;
  const conflict = save.error instanceof ApiError && save.error.status === 409;
  const review = (action: Review["action"]) => save.mutate({ action, revision: current.revision });
  return <>
    <fieldset className={css.block} disabled={save.isPending || conflict} aria-busy={save.isPending}>
      <p>Solo administración puede consultar estos costos. La revisión es interna y no envía correos al cliente.</p>
      {current && <Summary item={current} />}
      {editable && (editing || !current ? <EstimateEditor data={data} save={draft => save.mutate(draft)}
        cancel={current ? () => { setEditing(false); save.reset(); } : undefined} /> : <>
        <div className={css.actions}>
          {current.status === "draft" && <button type="button" className="button button-primary"
            onClick={() => review("submit")}>Enviar a revisión</button>}
          {current.status === "submitted" ? <>
            <button type="button" className="button button-primary" onClick={() => review("approve")}>Aprobar versión</button>
            <button type="button" className="button button-secondary" onClick={() => review("reject")}>Devolver</button>
          </> : <button type="button" className="button button-secondary" onClick={() => setEditing(true)}>Nueva versión</button>}
        </div>
        {current.status === "approved" && (data.has_milestones ? <div className={css.block}>
          <p>El proyecto ya tiene un plan de cobro. Revisa los hitos abajo. En Documentos selecciona
            «Cotización del proyecto» para preparar el borrador con esos importes.</p>
          <div><Link className="button button-secondary" href={`/dashboard/projects/${projectId}?tab=docs`}>
            Ir a Documentos</Link></div>
        </div> :
          data.can_publish ? <PaymentPlan current={current} publish={plan => save.mutate(plan)} /> :
            <p>Vincula un cliente al proyecto para preparar sus hitos.</p>)}
      </>)}
      {!editable && !current && <p>Aún no hay versiones.</p>}
      {previous.length > 0 && <details><summary>Historial ({previous.length})</summary>
        {previous.map(item => <Summary key={item.version} item={item} />)}</details>}
    </fieldset>
    {save.error && <p role="alert">{save.error.message} {conflict && <button className="button button-secondary"
      onClick={() => { setEditing(false); save.reset(); void query.refetch(); }}>Descartar edición y actualizar</button>}</p>}
  </>;
}

export function ProjectEstimate({ projectId }: { projectId: number }) {
  const user = getStoredUser();
  const { nivelDeRuta, cargado } = useMiAcceso();
  const [open, setOpen] = useState(false);
  const access = estimateAccess(user?.role, nivelDeRuta("/dashboard/projects"), nivelDeRuta("/dashboard/work-requests"));
  if (!user || !cargado || !access || !(projectId > 0)) return null;
  return <article className={`panel ${css.panel}`}>
    <button className={css.toggle} type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Calculator size={20} aria-hidden /> {access === "hours" ? "Proponer horas al proyecto" : "Estimación de costos"}
      <ChevronDown size={20} aria-hidden />
    </button>
    {open && (access === "hours" ? <HoursForm projectId={projectId} /> :
      <AdminEstimate projectId={projectId} userId={user.id} editable={access === "edit"} />)}
  </article>;
}
