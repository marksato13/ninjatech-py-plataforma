"use client";

import { useState } from "react";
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
import styles from "./work-orders.module.css";

const rechazo = (error: unknown) => error instanceof SessionExpiredError || esRechazoDeSesion(error);

export default function TrabajosPage() {
  const [nueva, setNueva] = useState(false);
  const solicitudes = useQuery({ queryKey: QK.workRequests(), queryFn: getWorkRequests });
  const cotizaciones = useQuery({ queryKey: QK.quotes(), queryFn: getQuotes });
  const ordenes = useQuery({ queryKey: QK.workOrders(), queryFn: getWorkOrders });

  const bloques = [
    { titulo: "Cotizaciones", q: cotizaciones, vacio: "No tienes cotizaciones.", filas: (cotizaciones.data ?? []).map((c) => ({
      id: c.id, href: `/portal/quotes/${c.id}`, texto: c.number, pie: `${dinero(c.total, c.currency)}, vigente hasta ${fechaCorta(c.valid_until)}`,
      insignia: <Insignia estado={c.status} de={COTIZACION} /> })) },
    { titulo: "Órdenes de trabajo", q: ordenes, vacio: "No tienes órdenes.", filas: (ordenes.data ?? []).map((o) => ({
      id: o.id, href: `/portal/work-orders/${o.id}`, texto: `${o.number}: ${o.title}`, pie: o.scheduled_for ? `Programada: ${fechaCorta(o.scheduled_for)}` : "Sin fecha",
      insignia: <Insignia estado={o.status} de={ORDEN} /> })) },
    { titulo: "Solicitudes", q: solicitudes, vacio: "No has pedido ningún trabajo.", filas: (solicitudes.data ?? []).map((r) => ({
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
      {bloques.map((b) => (
        <article className={`panel ${styles.bloque}`} key={b.titulo}>
          <h3 className={styles.titulo}>{b.titulo}</h3>
          {b.q.isLoading ? <LoadingState>Cargando…</LoadingState>
            : b.q.error ? <ErrorState onRetry={rechazo(b.q.error) ? undefined : () => void b.q.refetch()} retrying={b.q.isFetching}>No se pudo cargar: {mensajeError(b.q.error)}</ErrorState>
            : b.filas.length === 0 ? <p className={`muted-small ${styles.vacio}`}>{b.vacio}</p>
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
