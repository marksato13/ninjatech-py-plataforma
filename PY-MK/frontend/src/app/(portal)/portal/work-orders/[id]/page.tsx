"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getWorkOrder, moveWorkOrder, type OrdenDetalle } from "@/lib/api";
import { askReason, confirmApprove, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { ORDEN } from "@/components/ordenes/etiquetas";
import { DatosDeOrden, Historial, Insignia } from "@/components/ordenes/piezas";
import { WorkOrderProjects } from "@/components/ordenes/work-order-projects";
import { ValorarOrden } from "@/components/ordenes/valoracion";
import { mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";
import { LoadingState } from "@/components/ui/query-state";
import { AvisoDesactualizado, clasificarFallo, EstadoDetalle, idDeRuta, reintentarDetalle } from "@/components/ordenes/estado-detalle";

const LISTADO = { href: "/portal/work-orders", texto: "trabajos y cotizaciones" };

export default function OrdenPage() {
  const id = idDeRuta(useParams<{ id: string }>().id) ?? 0;
  const qc = useQueryClient();
  const { data: o, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: QK.workOrder(id), queryFn: () => getWorkOrder(id), enabled: id > 0, retry: reintentarDetalle,
  });
  const guardar = (v: OrdenDetalle) => {
    qc.setQueryData(QK.workOrder(v.id), v);
    void qc.invalidateQueries({ queryKey: QK.workOrders() });
  };
  const mover = useMutation({
    mutationFn: (v: { a: "accepted" | "in_progress"; note?: string }) => moveWorkOrder(id, v.a, v.note),
    onSuccess: (v) => { notifySuccess("Orden actualizada"); guardar(v); },
    onError: (e: unknown) => {
      notifyError("No se pudo cambiar la orden", mensajeError(e));
      void qc.invalidateQueries({ queryKey: QK.workOrder(id) });
    },
  });

  async function aceptar() {
    const ok = await confirmApprove({ title: "¿El trabajo está conforme?", text: "Tu conformidad queda registrada y después no se puede cambiar.", confirmText: "Dar conformidad" });
    if (ok) mover.mutate({ a: "accepted" });
  }
  async function observar() {
    const note = await askReason({ title: "¿Qué falta o no quedó bien?", text: "La orden vuelve a quien la atendió.", confirmText: "Enviar observación" });
    if (note !== null) mover.mutate({ a: "in_progress", note });
  }

  const fallo = id === 0 ? "direccion" : error ? clasificarFallo(error) : null;
  const reintentar = () => void refetch();
  if (isLoading) return <LoadingState>Cargando orden…</LoadingState>;
  // Con datos ya cargados, un corte deja la ficha con un aviso; una denegación la retira.
  if (!o || (fallo && fallo !== "conexion")) {
    return <EstadoDetalle fallo={fallo ?? "no-encontrado"} que="la orden" listado={LISTADO} onRetry={reintentar} retrying={isFetching} />;
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <Link className="link-inline" href="/portal/work-orders">Trabajos y cotizaciones</Link>
          <h2>{o.number}: {o.title}</h2>
        </div>
        <Insignia estado={o.status} de={ORDEN} />
      </div>
      {fallo === "conexion" && <AvisoDesactualizado que="la orden" onRetry={reintentar} retrying={isFetching} />}
      <article className="panel" style={{ display: "grid", gap: 16 }}>
        <DatosDeOrden o={o} />
        {o.status === "completed" ? (
          <div className={s.fila}>
            <button className="button button-primary button-sm" type="button" disabled={mover.isPending} onClick={aceptar}>Dar conformidad</button>
            <button className="button button-secondary button-sm" type="button" disabled={mover.isPending} onClick={observar}>Observar</button>
          </div>
        ) : null}
        <ValorarOrden key={o.id} orden={o} onValorada={(rating) => {
          notifySuccess("Gracias por tu valoración");
          guardar({ ...o, rating });
        }} />
      </article>
      <WorkOrderProjects orderId={o.id} clientId={o.client_id} portal />
      <Historial eventos={o.events} de={ORDEN} />
    </section>
  );
}
