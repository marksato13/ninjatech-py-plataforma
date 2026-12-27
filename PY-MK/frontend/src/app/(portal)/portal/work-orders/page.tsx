"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { getQuotes, getWorkOrders, getWorkRequests } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { COTIZACION, dinero, ORDEN, SOLICITUD } from "@/components/ordenes/etiquetas";
import { FormSolicitud } from "@/components/ordenes/form-solicitud";
import { Insignia } from "@/components/ordenes/piezas";
import { fechaCorta, mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { esRechazoDeSesion, SessionExpiredError } from "@/lib/session-expired";
import { coincide, FiltroLista, SinResultados, useFiltroUrl, type OpcionEstado } from "@/components/portal/filtro-lista";
import styles from "./work-orders.module.css";

const rechazo = (error: unknown) => error instanceof SessionExpiredError || esRechazoDeSesion(error);

// D-28: el mismo modelo de filtro que Tickets y Proyectos, agrupando los estados de cada cosa.
const ESTADOS: OpcionEstado[] = [
  { valor: "", texto: "Todos" }, { valor: "pendiente", texto: "Esperan tu respuesta" },
  { valor: "en-curso", texto: "En curso" }, { valor: "cerrados", texto: "Cerrados" },
];
type Grupo = "pendiente" | "en-curso" | "cerrados";
const grupoCotizacion = (e: string): Grupo => (e === "sent" ? "pendiente" : e === "draft" ? "en-curso" : "cerrados");
const grupoOrden = (e: string): Grupo => (e === "completed" ? "pendiente" : ["closed", "cancelled"].includes(e) ? "cerrados" : "en-curso");
const grupoSolicitud = (e: string): Grupo => (["converted", "discarded"].includes(e) ? "cerrados" : "en-curso");

export default function TrabajosPage() {
  return <Suspense fallback={<LoadingState>Cargando…</LoadingState>}><Trabajos /></Suspense>;
}

function Trabajos() {
  const filtro = useFiltroUrl();
  const pasa = (grupo: Grupo, textos: (string | null | undefined)[]) =>
    (!filtro.estado || filtro.estado === grupo) && coincide(textos, filtro.q);
  const [nueva, setNueva] = useState(false);
  const solicitudes = useQuery({ queryKey: QK.workRequests(), queryFn: getWorkRequests });
  const cotizaciones = useQuery({ queryKey: QK.quotes(), queryFn: getQuotes });
  const ordenes = useQuery({ queryKey: QK.workOrders(), queryFn: getWorkOrders });

  const bloques = [
    { titulo: "Cotizaciones", q: cotizaciones, vacio: "No tienes cotizaciones.", filas: (cotizaciones.data ?? [])
      .filter((c) => pasa(grupoCotizacion(c.status), [c.number, COTIZACION[c.status]?.texto])).map((c) => ({
      id: c.id, href: `/portal/quotes/${c.id}`, texto: c.number, pie: `${dinero(c.total, c.currency)}, vigente hasta ${fechaCorta(c.valid_until)}`,
      insignia: <Insignia estado={c.status} de={COTIZACION} /> })) },
    { titulo: "Órdenes de trabajo", q: ordenes, vacio: "No tienes órdenes.", filas: (ordenes.data ?? [])
      .filter((o) => pasa(grupoOrden(o.status), [o.number, o.title, ORDEN[o.status]?.texto])).map((o) => ({
      id: o.id, href: `/portal/work-orders/${o.id}`, texto: `${o.number}: ${o.title}`, pie: o.scheduled_for ? `Programada: ${fechaCorta(o.scheduled_for)}` : "Sin fecha",
      insignia: <Insignia estado={o.status} de={ORDEN} /> })) },
    { titulo: "Solicitudes", q: solicitudes, vacio: "No has pedido ningún trabajo.", filas: (solicitudes.data ?? [])
      .filter((r) => pasa(grupoSolicitud(r.status), [r.title, SOLICITUD[r.status]?.texto])).map((r) => ({
      id: r.id, href: null, texto: r.title, pie: fechaCorta(r.created_at), insignia: <Insignia estado={r.status} de={SOLICITUD} /> })) },
  ];

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Trabajos y cotizaciones</h2>
          <p className={`muted-small ${styles.intro}`}>Pide un trabajo, responde su cotización y da tu conformidad.</p>
        </div>
        <button className="button button-primary" type="button" onClick={() => setNueva(true)}>
          <Plus size={14} aria-hidden="true" /> Pedir un trabajo
        </button>
      </div>
      <FiltroLista filtro={filtro} opciones={ESTADOS} buscarEn="Buscar por número, título o estado"
        total={bloques.every((b) => b.q.isSuccess) ? bloques.reduce((t, b) => t + b.filas.length, 0) : null}
        nombre={["resultado", "resultados"]} />
      {filtro.hay && bloques.every((b) => b.q.isSuccess) && bloques.every((b) => b.filas.length === 0)
        && bloques.some((b) => (b.q.data?.length ?? 0) > 0) && <SinResultados onLimpiar={filtro.limpiar} />}
      {bloques.map((b) => (
        <article className={`panel ${styles.bloque}`} key={b.titulo}>
          <h3 className={styles.titulo}>{b.titulo}</h3>
          {b.q.isLoading ? <LoadingState>Cargando…</LoadingState>
            : b.q.error ? <ErrorState onRetry={rechazo(b.q.error) ? undefined : () => void b.q.refetch()} retrying={b.q.isFetching}>No se pudo cargar: {mensajeError(b.q.error)}</ErrorState>
            : b.filas.length === 0 ? <p className={`muted-small ${styles.vacio}`}>
              {filtro.hay && (b.q.data?.length ?? 0) > 0 ? "Nada con estos filtros." : b.vacio}</p>
            : (
              <div className={s.tarjetas}>
                {b.filas.map((f) => (
                  <div className={s.tarjeta} key={f.id}>
                    <div className={s.cabeza}>
                      <span className={s.titulo}>{f.href ? <Link href={f.href}>{f.texto}</Link> : f.texto}</span>
                      {f.insignia}
                    </div>
                    <span className="muted-small">{f.pie}</span>
                  </div>
                ))}
              </div>
            )}
        </article>
      ))}
      {nueva ? <FormSolicitud comoCliente onClose={() => setNueva(false)} /> : null}
    </section>
  );
}
