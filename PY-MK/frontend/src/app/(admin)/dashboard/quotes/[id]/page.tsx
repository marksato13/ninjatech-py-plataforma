"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { decideQuote, getQuote, newQuoteVersion, type CotizacionDetalle } from "@/lib/api";
import { askReason, confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { ConflictCopy, EditorCotizacion, ReviewSummary, type UnsavedQuote } from "@/components/ordenes/editor-cotizacion";
import { useCommercialAccess } from "@/components/commercial/access";
import { quoteStatus } from "../../work-requests/queue";
import { COTIZACION, diaDeLima } from "@/components/ordenes/etiquetas";
import { Historial, Insignia, ItemsDeCotizacion } from "@/components/ordenes/piezas";
import { DescargarCotizacion } from "@/components/ordenes/descargar-cotizacion";
import { fechaCorta, mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";
import { LoadingState } from "@/components/ui/query-state";
import { AvisoDesactualizado, clasificarFallo, EstadoDetalle, idDeRuta, reintentarDetalle } from "@/components/ordenes/estado-detalle";

const LISTADO = { href: "/dashboard/work-requests", texto: "solicitudes y cotizaciones" };

export default function CotizacionPage() {
  const id = idDeRuta(useParams<{ id: string }>().id) ?? 0;
  const router = useRouter();
  const { canRead, canWrite } = useCommercialAccess();
  const edit = canWrite("quotes");
  const approve = edit && canWrite("work-orders");
  const qc = useQueryClient();
  const [conflict, setConflict] = useState<UnsavedQuote | null>(null);
  const copy = edit && conflict?.id === id ? <ConflictCopy copy={conflict} /> : null;
  const { data: q, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: QK.quote(id), queryFn: () => getQuote(id), enabled: id > 0, retry: reintentarDetalle,
    // Releer al volver a la ventana no debe pisar lo que se está escribiendo.
    refetchOnWindowFocus: false,
  });

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: QK.quotes() }),
      qc.invalidateQueries({ queryKey: QK.workRequests() }),
      qc.invalidateQueries({ queryKey: QK.allAlerts() }),
      canRead("work-orders") && qc.invalidateQueries({ queryKey: QK.workOrders() }),
    ]);
  }
  const guardar = (v: CotizacionDetalle) => {
    setConflict(null);
    qc.setQueryData(QK.quote(v.id), v);
    void refresh();
  };
  const fallo = (titulo: string) => (e: unknown) => {
    notifyError(titulo, mensajeError(e));
    void qc.invalidateQueries({ queryKey: QK.quote(id) });
  };
  const decidir = useMutation({
    mutationFn: (v: { decision: "approved" | "rejected"; note: string }) => decideQuote(id, v.decision, v.note),
    onSuccess: (v) => { notifySuccess("Decisión registrada"); guardar(v); },
    onError: fallo("No se pudo registrar la decisión"),
  });
  const version = useMutation({
    mutationFn: () => newQuoteVersion(id),
    onSuccess: (v) => { guardar(v); router.push(`/dashboard/quotes/${v.id}`); },
    onError: fallo("No se pudo crear la versión"),
  });

  async function registrar(decision: "approved" | "rejected") {
    const note = await askReason({
      title: decision === "approved" ? "El cliente aprobó por otro medio" : "El cliente rechazó por otro medio",
      text: "Anota quién lo dijo, cuándo y cómo. Queda en el historial.",
      confirmText: "Registrar decisión",
    });
    if (note !== null) decidir.mutate({ decision, note });
  }
  async function nuevaVersion() {
    const ok = await confirmAction({
      title: "¿Crear una versión nueva?", text: "Se copia en un borrador y esta versión deja de poder aprobarse.", confirmText: "Crear versión",
    });
    if (ok) version.mutate();
  }

  const falloCarga = id === 0 ? "direccion" : error ? clasificarFallo(error) : null;
  const reintentar = () => void refetch();
  if (isLoading) return <LoadingState>Cargando cotización…</LoadingState>;
  // Con datos ya cargados, un corte deja la ficha con un aviso; una denegación la retira.
  // La copia de lo no guardado se muestra siempre, para no perderla.
  if (!q || (falloCarga && falloCarga !== "conexion")) return (
    <>
      <EstadoDetalle fallo={falloCarga ?? "no-encontrado"} que="la cotización" listado={LISTADO} onRetry={reintentar} retrying={isFetching} />
      {copy}
    </>
  );
  const status = quoteStatus(q, diaDeLima());
  const ocupado = decidir.isPending || version.isPending;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <Link className="link-inline" href={`/dashboard/work-requests?request=${q.request_id}`}>Ver solicitud #{q.request_id}</Link>
          <h2>{q.number}</h2>
          <p className="muted-small" style={{ margin: 0 }}>
            Versión {q.version}. {status === "expired" ? "Venció el" : "Fecha de vigencia"} {fechaCorta(q.valid_until)}
          </p>
        </div>
        <div className={s.fila}>
          <Insignia estado={status} de={COTIZACION} />
          <DescargarCotizacion q={q} />
        </div>
      </div>
      {falloCarga === "conexion" && <AvisoDesactualizado que="la cotización" onRetry={reintentar} retrying={isFetching} />}
      {copy}
      {edit && status === "draft" ? (
        <EditorCotizacion key={`${q.id}-${q.review?.revision}-${q.review?.status}`}
          q={q} onCambio={guardar} onRefresh={refresh} onConflict={setConflict} />
      ) : (
        <article className="panel" style={{ display: "grid", gap: 14 }}>
          {status === "draft" && q.review && <ReviewSummary q={q} />}
          <ItemsDeCotizacion q={q} />
          <div className={s.fila}>
            {edit && status === "sent" ? (
              <>
                {approve ? (
                  <button className="button button-primary button-sm" type="button" disabled={ocupado} onClick={() => registrar("approved")}>Registrar aprobación</button>
                ) : (
                  <span className="muted-small">La aprobación genera una orden. Necesitas permiso de edición en Órdenes de trabajo.</span>
                )}
                <button className="button button-secondary button-sm" type="button" disabled={ocupado} onClick={() => registrar("rejected")}>Registrar rechazo</button>
              </>
            ) : null}
            {edit && ["sent", "expired", "rejected"].includes(status) ? (
              <button className="button button-ghost button-sm" type="button" disabled={ocupado} onClick={nuevaVersion}>Nueva versión</button>
            ) : null}
            {canRead("work-orders") && q.work_order_id ? <Link className="button button-primary button-sm" href={`/dashboard/work-orders/${q.work_order_id}`}>Ver orden #{q.work_order_id}</Link> : null}
          </div>
        </article>
      )}
      <Historial eventos={q.events} de={COTIZACION} />
    </section>
  );
}
