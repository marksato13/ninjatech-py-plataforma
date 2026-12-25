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
import { fechaCorta, mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";
import { LoadingState } from "@/components/ui/query-state";

export default function CotizacionPage() {
  const id = Number(useParams<{ id: string }>().id);
  const router = useRouter();
  const { canRead, canWrite } = useCommercialAccess();
  const edit = canWrite("quotes");
  const approve = edit && canWrite("work-orders");
  const qc = useQueryClient();
  const [conflict, setConflict] = useState<UnsavedQuote | null>(null);
  const copy = edit && conflict?.id === id ? <ConflictCopy copy={conflict} /> : null;
  const { data: q, isLoading, error } = useQuery({
    queryKey: QK.quote(id), queryFn: () => getQuote(id), enabled: Number.isInteger(id) && id > 0,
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

  if (isLoading) return <LoadingState>Cargando cotización…</LoadingState>;
  if (error || !q) return (
    <section className="page-stack">
      <p className="form-error" role="alert">No se pudo cargar la cotización. {mensajeError(error)}</p>
      {copy}
      <button type="button" className="button button-secondary" onClick={refresh}>Reintentar</button>
    </section>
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
        <Insignia estado={status} de={COTIZACION} />
      </div>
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
