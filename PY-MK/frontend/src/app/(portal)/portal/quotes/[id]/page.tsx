"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { decideQuote, getQuote } from "@/lib/api";
import { askReason, confirmApprove, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { COTIZACION, dinero } from "@/components/ordenes/etiquetas";
import { Historial, Insignia, ItemsDeCotizacion } from "@/components/ordenes/piezas";
import { DescargarCotizacion } from "@/components/ordenes/descargar-cotizacion";
import { fechaCorta, mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";
import { LoadingState } from "@/components/ui/query-state";
import { AvisoDesactualizado, clasificarFallo, EstadoDetalle, idDeRuta, reintentarDetalle } from "@/components/ordenes/estado-detalle";

const LISTADO = { href: "/portal/work-orders", texto: "trabajos y cotizaciones" };

export default function CotizacionPortalPage() {
  const id = idDeRuta(useParams<{ id: string }>().id) ?? 0;
  const qc = useQueryClient();
  const { data: q, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: QK.quote(id), queryFn: () => getQuote(id), enabled: id > 0, retry: reintentarDetalle,
  });
  const decidir = useMutation({
    mutationFn: (v: { decision: "approved" | "rejected"; note?: string }) => decideQuote(id, v.decision, v.note),
    onSuccess: (v) => {
      notifySuccess(v.status === "approved" ? "Cotización aprobada" : "Respuesta enviada");
      qc.setQueryData(QK.quote(id), v);
    },
    onError: (e: unknown) => notifyError("No se pudo registrar tu respuesta", mensajeError(e)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: QK.quotes() });
      void qc.invalidateQueries({ queryKey: QK.workOrders() });
      void qc.invalidateQueries({ queryKey: QK.workRequests() });
    },
  });

  const fallo = id === 0 ? "direccion" : error ? clasificarFallo(error) : null;
  const reintentar = () => void refetch();
  if (isLoading) return <LoadingState>Cargando cotización…</LoadingState>;
  // Con datos ya cargados, un corte deja la ficha con un aviso; una denegación la retira.
  if (!q || (fallo && fallo !== "conexion")) {
    return <EstadoDetalle fallo={fallo ?? "no-encontrado"} que="la cotización" listado={LISTADO} onRetry={reintentar} retrying={isFetching} />;
  }

  async function aprobar(total: string) {
    const ok = await confirmApprove({ title: `¿Aprobar por ${total}?`, text: "Se creará la orden de trabajo. Después no se puede cambiar.", confirmText: "Aprobar cotización" });
    if (ok) decidir.mutate({ decision: "approved" });
  }
  async function rechazar() {
    const note = await askReason({ title: "¿Por qué la rechazas?", text: "Es opcional: puedes dejarlo vacío.", confirmText: "Rechazar cotización", minLength: 0 });
    if (note !== null) decidir.mutate({ decision: "rejected", note: note || undefined });
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <Link className="link-inline" href="/portal/work-orders">Trabajos y cotizaciones</Link>
          <h2>{q.number}</h2>
          <p className="muted-small" style={{ margin: 0 }}>Vigente hasta {fechaCorta(q.valid_until)}</p>
        </div>
        <div className={s.fila}>
          <Insignia estado={q.status} de={COTIZACION} />
          <DescargarCotizacion q={q} />
        </div>
      </div>
      {fallo === "conexion" && <AvisoDesactualizado que="la cotización" onRetry={reintentar} retrying={isFetching} />}
      <article className="panel" style={{ display: "grid", gap: 14 }}>
        <ItemsDeCotizacion q={q} />
        <div className={s.fila}>
          {q.status === "sent" ? (
            <>
              <button className="button button-primary button-sm" type="button" disabled={decidir.isPending} onClick={() => aprobar(dinero(q.total, q.currency))}>Aprobar</button>
              <button className="button button-secondary button-sm" type="button" disabled={decidir.isPending} onClick={rechazar}>Rechazar</button>
            </>
          ) : null}
          {q.work_order_id ? <Link className="button button-primary button-sm" href={`/portal/work-orders/${q.work_order_id}`}>Ver orden</Link> : null}
        </div>
      </article>
      <Historial eventos={q.events} de={COTIZACION} />
    </section>
  );
}
