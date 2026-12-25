"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { FileText, FolderKanban, Wallet } from "lucide-react";

import { fechaCorta } from "@/components/ninja-dev/etiquetas";
import { COTIZACION, diaDeLima, dinero, SOLICITUD } from "@/components/ordenes/etiquetas";
import { Insignia } from "@/components/ordenes/piezas";
import { ESTADO_PAGO } from "@/components/tracking/hitos-de-pago";
import { getClientWorkRequests, type Cotizacion, type PagosCliente, type ProjectItem } from "@/lib/api";
import { QK } from "@/lib/query-keys";

import { quoteStatus, requestQueue } from "../../work-requests/queue";
import { pagadosAlFinal, plural, proyectosPorEstado, resumenDeCotizaciones, resumenDePagos } from "./cifras";
import { LoadingState } from "@/components/ui/query-state";

type Consulta<T> = Pick<UseQueryResult<T>, "data" | "isError" | "refetch">;

function Tarjeta({ icono, titulo, valor, detalle, alerta, ancha, onAbrir }: {
  icono: ReactNode; titulo: string; valor: ReactNode; detalle: string; alerta?: boolean; ancha?: boolean; onAbrir: () => void;
}) {
  return (
    <button type="button" className={`metric-card panel min-w-0 ${ancha ? "max-[760px]:col-span-2" : ""}`} onClick={onAbrir}>
      <span className="flex items-center gap-2 text-[0.82rem] text-[var(--muted)]">{icono}{titulo}</span>
      <strong className="[overflow-wrap:anywhere]">{valor}</strong>
      <span className={`text-[0.82rem] ${alerta ? "font-semibold text-[var(--danger)]" : "text-[var(--muted)]"}`}>{detalle}</span>
    </button>
  );
}

/** Lo primero de la ficha: qué debe, qué tiene por responder y qué se le está haciendo. */
export function TarjetasComerciales({ pagos, cotizaciones, proyectos, onAbrir }: {
  pagos?: Consulta<PagosCliente>; cotizaciones?: Consulta<Cotizacion[]>; proyectos?: Consulta<ProjectItem[]>;
  onAbrir: (pestana: "payments" | "quotes" | "projects") => void;
}) {
  if (!pagos && !cotizaciones && !proyectos) return null;
  const estado = (c: Consulta<unknown>) => c.isError ? "No se pudo cargar" : c.data ? null : "Cargando…";
  const p = pagos?.data ? resumenDePagos(pagos.data.milestones) : null;
  const q = cotizaciones?.data ? resumenDeCotizaciones(cotizaciones.data, diaDeLima()) : null;
  const porCobrar = pagos?.data?.totals.filter((t) => Number(t.pending) > 0) ?? [];
  return (
    <div className="grid grid-cols-2 gap-[10px] min-[761px]:grid-cols-3 min-[761px]:gap-5">
      {pagos ? (
        <Tarjeta ancha icono={<Wallet size={16} aria-hidden="true" />} titulo="Por cobrar" onAbrir={() => onAbrir("payments")}
          alerta={!!p?.vencidos}
          valor={!p ? "–" : porCobrar.length
            ? porCobrar.map((t) => <span className="block" key={t.currency}>{dinero(t.pending, t.currency)}</span>)
            : dinero(0, "PEN")}
          detalle={estado(pagos) ?? (p?.vencidos ? plural(p.vencidos, "pago vencido", "pagos vencidos")
            : p?.proximo ? `El próximo vence el ${fechaCorta(p.proximo)}`
              : p?.abiertos ? "Sin fecha de vencimiento" : "Nada pendiente")} />
      ) : null}
      {cotizaciones ? (
        <Tarjeta icono={<FileText size={16} aria-hidden="true" />} titulo="Cotizaciones por responder"
          onAbrir={() => onAbrir("quotes")} valor={q ? q.enEspera : "–"}
          detalle={estado(cotizaciones) ?? (q?.vence ? `La primera vence el ${fechaCorta(q.vence)}`
            : q?.borradores ? plural(q.borradores, "en borrador", "en borrador") : "Ninguna en espera")} />
      ) : null}
      {proyectos ? (
        <Tarjeta icono={<FolderKanban size={16} aria-hidden="true" />} titulo="Proyectos" onAbrir={() => onAbrir("projects")}
          valor={proyectos.data ? proyectos.data.length : "–"}
          detalle={estado(proyectos) ?? (proyectosPorEstado(proyectos.data ?? []) || "Todavía no tiene")} />
      ) : null}
    </div>
  );
}

function Fallo({ texto, onReintentar }: { texto: string; onReintentar: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3">
      <p className="form-error">{texto}</p>
      <button className="button button-secondary" type="button" onClick={onReintentar}>Reintentar</button>
    </div>
  );
}

// En pantallas estrechas cada fila pasa a dos columnas: qué es a la izquierda, importe y fecha o estado a la derecha.
const DERECHA_1 = "max-[900px]:col-start-2 max-[900px]:row-start-1 max-[900px]:text-right";
const DERECHA_2 = "max-[900px]:col-start-2 max-[900px]:row-start-2 max-[900px]:text-right";

const FILA_COTIZACION = "!grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.1fr)] max-[900px]:!grid-cols-[minmax(0,1fr)_auto]";

/** Cada solicitud del cliente con su última cotización. Las versiones anteriores se cuentan, no se listan. */
export function CotizacionesCliente({ clientId, cotizaciones }: { clientId: number; cotizaciones: Consulta<Cotizacion[]> }) {
  const solicitudes = useQuery({
    queryKey: QK.clientWorkRequests(clientId),
    queryFn: () => getClientWorkRequests(clientId),
  });
  // Se lee siempre: TanStack Query solo avisa de los campos leídos. Leerlo después de las
  // solicitudes dejaba la vista cargando cuando las cotizaciones llegaban antes.
  const { data: lista, isError: sinCotizaciones } = cotizaciones;
  const hoy = diaDeLima();
  const filas = solicitudes.data && lista
    ? requestQueue(solicitudes.data, lista, hoy, diaDeLima(7)) : null;
  return (
    <article className="panel min-w-0">
      <div className="panel-head">
        <h3>Cotizaciones</h3>
        <Link className="button button-ghost" href="/dashboard/work-requests">Ir a Solicitudes y cotizaciones</Link>
      </div>
      {solicitudes.isError || sinCotizaciones ? (
        <Fallo texto="No se pudieron cargar las cotizaciones." onReintentar={() => {
          if (solicitudes.isError) void solicitudes.refetch();
          if (sinCotizaciones) void cotizaciones.refetch();
        }} />
      ) : !filas ? <LoadingState>Cargando cotizaciones…</LoadingState>
        : filas.length === 0 ? <p className="empty-state">Este cliente todavía no tiene solicitudes ni cotizaciones.</p> : (
          <div className="table-like">
            <div className={`table-row table-head ${FILA_COTIZACION} max-[900px]:!hidden`}>
              <span>Solicitud</span><span>Cotización</span><span>Total</span><span>Estado</span>
            </div>
            {filas.map(({ request, versions: [ultima, ...previas] }) => {
              const estado = ultima && quoteStatus(ultima, hoy);
              return (
                <div className={`table-row items-center ${FILA_COTIZACION}`} key={request.id}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{request.title}</span>
                  <span>
                    {ultima ? <Link className="underline" href={`/dashboard/quotes/${ultima.id}`}>{ultima.number}</Link> : "Sin cotización"}
                    {previas.length ? <span className="muted-small block">{plural(previas.length, "versión anterior", "versiones anteriores")}</span> : null}
                  </span>
                  <strong className={`font-semibold tabular-nums ${DERECHA_1}`}>{ultima ? dinero(ultima.total, ultima.currency) : null}</strong>
                  <span className={DERECHA_2}>
                    {estado ? <Insignia estado={estado} de={COTIZACION} /> : <Insignia estado={request.status} de={SOLICITUD} />}
                    {estado === "sent" ? <span className="muted-small block">Vence el {fechaCorta(ultima.valid_until)}</span> : null}
                  </span>
                </div>
              );
            })}
          </div>
        )}
    </article>
  );
}

const FILA_PAGO = "!grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.9fr)] max-[900px]:!grid-cols-[minmax(0,1fr)_auto]";

/** Los pagos de todos sus proyectos. Se registran y cambian de estado en la ficha de cada proyecto. */
export function PagosDelCliente({ pagos }: { pagos: Consulta<PagosCliente> }) {
  const { data } = pagos;
  return (
    <article className="panel min-w-0">
      <div className="panel-head">
        <div>
          <h3>Pagos</h3>
          <p className="muted-small m-0">Para registrar un pago o cambiar su estado, abre el proyecto.</p>
        </div>
      </div>
      {pagos.isError ? <Fallo texto="No se pudieron cargar los pagos." onReintentar={() => void pagos.refetch()} />
        : !data ? <LoadingState>Cargando pagos…</LoadingState>
          : data.milestones.length === 0 ? <p className="empty-state">Ningún proyecto de este cliente tiene pagos registrados.</p> : (
            <div className="grid gap-4">
              <ul className="m-0 grid list-none gap-1 p-0">
                {data.totals.map((t) => (
                  <li key={t.currency}>
                    <strong>{dinero(t.pending, t.currency)}</strong> por cobrar de {dinero(t.total, t.currency)}.
                    Ya pagó {dinero(t.paid, t.currency)}.
                  </li>
                ))}
              </ul>
              <div className="table-like">
                <div className={`table-row table-head ${FILA_PAGO} max-[900px]:!hidden`}>
                  <span>Pago</span><span>Proyecto</span><span>Monto</span><span>Vencimiento</span><span>Estado</span>
                </div>
                {pagadosAlFinal(data.milestones).map((h) => (
                  <div className={`table-row items-center ${FILA_PAGO}`} key={h.id}>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{h.title}</span>
                    <Link className="min-w-0 underline [overflow-wrap:anywhere]" href={`/dashboard/projects/${h.project_id}`}>{h.project_name}</Link>
                    <strong className={`font-semibold tabular-nums ${DERECHA_1}`}>{dinero(h.amount, h.currency)}</strong>
                    <span className={DERECHA_2}>{h.due_date ? fechaCorta(h.due_date) : "Sin fecha"}</span>
                    <span className="flex flex-wrap gap-2">
                      <span className={`badge ${ESTADO_PAGO[h.status].cls}`}>{ESTADO_PAGO[h.status].label}</span>
                      {h.overdue ? <span className="badge badge-rejected">Vencido</span> : null}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
    </article>
  );
}
