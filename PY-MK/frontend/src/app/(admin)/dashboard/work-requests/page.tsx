"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, FileText, Inbox, Plus } from "lucide-react";

import { createQuote, getClients, getQuotes, getWorkRequests, moveWorkRequest, type Cotizacion } from "@/lib/api";
import { askReason, notifyError } from "@/lib/alerts";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { useLineas } from "@/lib/hooks/use-lineas";
import { QK } from "@/lib/query-keys";
import { COTIZACION, diaDeLima, dinero, PRIORIDAD, SOLICITUD } from "@/components/ordenes/etiquetas";
import { FormSolicitud } from "@/components/ordenes/form-solicitud";
import { Insignia } from "@/components/ordenes/piezas";
import { fechaCorta, mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";

import { useCommercialAccess } from "@/components/commercial/access";
import { matchesRequest, quoteStatus, requestQueue, type Queue } from "./queue";
import { ReviewSettings } from "./review-policy";
import styles from "./queue.module.css";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

const filters: [Queue, string][] = [
  ["all", "Todas"], ["new", "Por revisar"], ["draft", "Borradores"], ["review", "En gerencia"],
  ["due", "Vencen en 7 días o menos"], ["expired", "Vencidas"],
];

function QuoteLine({ quote, today, queue, showOrder }: {
  quote: Cotizacion; today: string; queue?: Queue; showOrder: boolean;
}) {
  const status = quoteStatus(quote, today);
  return (
    <div className={styles.quote}>
      <Link className="link-inline" href={`/dashboard/quotes/${quote.id}`}>
        <FileText size={16} aria-hidden="true" />{quote.number}
      </Link>
      <span>Versión {quote.version}</span>
      <Insignia estado={status} de={COTIZACION} />
      {queue === "review" && <span className={styles.pending}>En gerencia</span>}
      <strong>{dinero(quote.total, quote.currency)}</strong>
      {status === "sent" || status === "expired" ? (
        <time dateTime={quote.valid_until} data-queue={queue}>
          {status === "expired" ? "Venció el " : quote.valid_until === today ? "Vence hoy, " : "Vence el "}
          {fechaCorta(quote.valid_until)}
        </time>
      ) : null}
      {showOrder && quote.work_order_id ? (
        <Link className="link-inline" href={`/dashboard/work-orders/${quote.work_order_id}`}>
          <ClipboardList size={16} aria-hidden="true" />Ver orden #{quote.work_order_id}
        </Link>
      ) : null}
    </div>
  );
}

export default function SolicitudesPage() {
  return <Suspense fallback={<LoadingState>Cargando solicitudes…</LoadingState>}><RequestInbox /></Suspense>;
}

function RequestInbox() {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const requestId = params.get("request");
  const { canRead, canWrite, viewer } = useCommercialAccess();
  const edit = canWrite("quotes");
  const readClients = canRead("clients");
  const readOrders = canRead("work-orders");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const queue = filters.find(([key]) => key === params.get("queue"))?.[0] ?? "all";
  function setQueue(value: Queue, clearRequest = false) {
    const next = new URLSearchParams(params.toString());
    if (value === "all") next.delete("queue");
    else next.set("queue", value);
    if (clearRequest) next.delete("request");
    router.replace(`/dashboard/work-requests${next.size ? `?${next}` : ""}`, { scroll: false });
  }
  const [nueva, setNueva] = useState(false);

  const requests = useQuery({ queryKey: QK.workRequests(), queryFn: getWorkRequests });
  const quotes = useQuery({ queryKey: QK.quotes(), queryFn: getQuotes });
  const clients = useQuery({ queryKey: QK.clients(), queryFn: getClients, enabled: readClients });
  const companies = new Map(readClients && clients.isSuccess ? clients.data.map(c => [c.id, c.company_name]) : []);
  const { modo, nombre, enModo } = useLineas();

  const mover = useMutation({
    mutationFn: (v: { id: number; status: "reviewing" | "discarded"; note?: string }) => moveWorkRequest(v.id, v.status, v.note),
    onSettled: () => qc.invalidateQueries({ queryKey: QK.workRequests() }),
    onError: (e: unknown) => notifyError("No se pudo cambiar la solicitud", mensajeError(e)),
  });
  const cotizar = useMutation({
    mutationFn: (id: number) => createQuote(id, { items: [], valid_until: diaDeLima(15), currency: "PEN", with_igv: true }),
    onSuccess: (q) => {
      qc.setQueryData(QK.quote(q.id), q);
      void qc.invalidateQueries({ queryKey: QK.quotes() });
      router.push(`/dashboard/quotes/${q.id}`);
    },
    onError: (e: unknown) => notifyError("No se pudo crear la cotización", mensajeError(e)),
  });

  async function descartar(id: number) {
    const note = await askReason({ title: "¿Por qué se descarta?", text: "El cliente verá este motivo.", confirmText: "Descartar solicitud" });
    if (note !== null) mover.mutate({ id, status: "discarded", note });
  }

  if (requests.isPending) return <LoadingState>Cargando solicitudes…</LoadingState>;
  if (requests.isError) return (
    <ErrorState onRetry={() => void requests.refetch()} retrying={requests.isFetching}>No se pudieron cargar las solicitudes. {mensajeError(requests.error)}</ErrorState>
  );

  const today = diaDeLima();
  const all = requests.data;
  const inScope = all.filter(r => enModo(r.line_id));
  const loadedQuotes = quotes.isSuccess ? quotes.data : [];
  const rows = requestQueue(inScope, loadedQuotes, today, diaDeLima(7))
    .filter(row => !requestId || String(row.request.id) === requestId)
    .filter(row => !status || row.request.status === status)
    .filter(row => matchesRequest(row, companies.get(row.request.client_id), search));
  const visible = rows.filter(row => queue === "all" || row.queue === queue);
  const busy = mover.isPending || cotizar.isPending;

  function clearFilters() {
    setSearch("");
    setQueue("all", true);
    setStatus("");
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Solicitudes y cotizaciones</h2>
          <AvisoModo modo={modo} visibles={inScope.length} total={all.length} />
        </div>
        {edit && (
          <div className="panel-actions">
            {viewer.role === "super_admin" && <ReviewSettings key={viewer.id} viewerId={viewer.id} />}
            {readClients ? (
              <button className="button button-primary" type="button" onClick={() => setNueva(true)}>
                <Plus size={16} aria-hidden="true" /> Nueva solicitud
              </button>
            ) : <span className="muted-small">Para registrar solicitudes necesitas acceso a Clientes.</span>}
          </div>
        )}
      </div>
      {requestId ? (
        <div className={s.fila}>
          <strong>Solicitud de origen</strong>
          <button className="button button-secondary" type="button" onClick={clearFilters}>Ver toda la bandeja</button>
        </div>
      ) : null}
      <div className={styles.queue} role="group" aria-label="Filtrar por seguimiento">
        {filters.map(([key, label]) => {
          const unavailable = !quotes.isSuccess && key !== "all" && key !== "new";
          return (
            <button type="button" key={key} data-queue={key} aria-pressed={queue === key}
              disabled={unavailable} onClick={() => setQueue(key)}>
              {label}
              <strong>{unavailable ? "—" : key === "all" ? rows.length : rows.filter(row => row.queue === key).length}</strong>
            </button>
          );
        })}
      </div>
      <div className={styles.tools}>
        <input type="search" aria-label="Buscar en solicitudes" value={search} onChange={e => setSearch(e.target.value)}
          placeholder={readClients ? "Solicitud, cliente o cotización" : "Solicitud o cotización"} />
        <select aria-label="Filtrar por estado" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Todos los estados</option>
          {Object.entries(SOLICITUD).map(([key, label]) => <option key={key} value={key}>{label.texto}</option>)}
        </select>
        {search || status || queue !== "all" ? (
          <button type="button" className="button button-ghost" onClick={clearFilters}>Limpiar filtros</button>
        ) : null}
      </div>
      {quotes.isPending ? <LoadingState>Cargando cotizaciones…</LoadingState> : null}
      {quotes.isError ? (
        <ErrorState onRetry={() => void quotes.refetch()} retrying={quotes.isFetching}>No se pudieron cargar las cotizaciones.</ErrorState>
      ) : null}
      {readClients && clients.isError ? <p role="alert">No se pudieron cargar los nombres de clientes. Mostramos sus códigos.</p> : null}
      {all.length >= 500 || loadedQuotes.length >= 500 ? (
        <p role="status">Vista parcial. Los filtros usan hasta 500 solicitudes y 500 cotizaciones recientes.</p>
      ) : null}
      <div className={styles.list}>
        {!visible.length && quotes.isSuccess ? (
          <EmptyState
            icon={Inbox}
            title={requestId ? "La solicitud no aparece en esta vista." :
              all.length ? "Ninguna solicitud con estos filtros." : "Todavía no hay solicitudes."}
            description={requestId ? "Revisa la línea y los filtros." : undefined}
          />
        ) : null}
        {visible.map(({ request: r, versions, queue: category, open }) => (
          <article className={styles.item} key={r.id}>
            <div className={s.cabeza}>
              <h3>#{r.id} {r.title}</h3>
              {r.service_id && canRead("services") ? (
                <span className="badge">Oferta #{r.service_id}{r.service_request_id ? " · Solicitud de servicio #" + r.service_request_id : ""}</span>
              ) : null}
              <Insignia estado={r.status} de={SOLICITUD} />
            </div>
            <div className={s.fila}>
              <span className="muted-small">
                {companies.get(r.client_id) ?? `Cliente #${r.client_id}`}, prioridad {PRIORIDAD[r.priority].toLowerCase()}, {fechaCorta(r.created_at)}
              </span>
              {nombre(r.line_id) ? <span className="tag">{nombre(r.line_id)}</span> : null}
            </div>
            {r.description ? <p className={s.texto}>{r.description}</p> : null}
            {versions.length ? (
              <div className={styles.versions}>
                <QuoteLine quote={versions[0]} today={today} queue={category} showOrder={readOrders} />
                {versions.length > 1 ? (
                  <details>
                    <summary>Versiones anteriores ({versions.length - 1})</summary>
                    {versions.slice(1).map(quote => <QuoteLine key={quote.id} quote={quote} today={today} showOrder={readOrders} />)}
                  </details>
                ) : null}
              </div>
            ) : null}
            {edit && r.status === "new" ? (
              <div className={s.fila}>
                <button className="button button-secondary" type="button" disabled={busy} onClick={() => mover.mutate({ id: r.id, status: "reviewing" })}>Pasar a revisión</button>
              </div>
            ) : null}
            {edit && r.status === "reviewing" && !open && quotes.isSuccess ? (
              <div className={s.fila}>
                <button className="button button-primary" type="button" disabled={busy} onClick={() => cotizar.mutate(r.id)}>Crear cotización</button>
                <button className="button button-ghost" type="button" disabled={busy} onClick={() => descartar(r.id)}>Descartar</button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
      {nueva && edit && readClients ? <FormSolicitud comoCliente={false} readCatalog={canRead("services")} onClose={() => setNueva(false)} /> : null}
    </section>
  );
}
