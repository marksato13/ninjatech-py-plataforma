"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList } from "lucide-react";

import { getWorkOrder, getWorkOrders, moveWorkOrder, type Orden } from "@/lib/api";
import { askReason, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { ORDEN } from "@/components/ordenes/etiquetas";
import { DatosDeOrden, Historial, Insignia } from "@/components/ordenes/piezas";
import { WorkOrderProjects } from "@/components/ordenes/work-order-projects";
import { fechaCorta, mensajeError } from "@/components/ninja-dev/etiquetas";
import { Modal } from "@/components/ui/modal";
import { AnotarHoras } from "@/components/horas/anotar-horas";
import s from "@/components/ordenes/ordenes.module.css";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { AvisoDesactualizado, clasificarFallo, mensajeDetalle, reintentarDetalle } from "@/components/ordenes/estado-detalle";

type Destino = "in_progress" | "on_hold" | "completed";

/** Ficha de una orden dentro del diálogo. Mismo criterio que la ficha completa (D-03). */
function Detalle({ id }: { id: number }) {
  const { data: o, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: QK.workOrder(id), queryFn: () => getWorkOrder(id), retry: reintentarDetalle,
  });
  const fallo = error ? clasificarFallo(error) : null;
  const reintentar = () => void refetch();
  if (isLoading) return <LoadingState>Cargando orden…</LoadingState>;
  // Con datos ya cargados, un corte deja la ficha con un aviso; una denegación la retira.
  if (!o || (fallo && fallo !== "conexion")) {
    const motivo = fallo ?? "no-encontrado";
    return (
      <ErrorState onRetry={motivo === "conexion" ? reintentar : undefined} retrying={isFetching}>
        {motivo === "no-encontrado" ? "Esta orden ya no está disponible para tu cuenta." : mensajeDetalle(motivo, "la orden")}
      </ErrorState>
    );
  }
  return (
    <div className={s.detalle}>
      {fallo === "conexion" && <AvisoDesactualizado que="la orden" onRetry={reintentar} retrying={isFetching} />}
      <DatosDeOrden o={o} />
      <WorkOrderProjects orderId={o.id} clientId={o.client_id} />
      <Historial eventos={o.events} de={ORDEN} />
    </div>
  );
}

export default function MisOrdenesPage() {
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState<Orden | null>(null);
  const { data: ordenes = [], isLoading, isFetching, error, refetch } = useQuery({ queryKey: QK.workOrders(), queryFn: getWorkOrders });
  const mover = useMutation({
    mutationFn: (v: { id: number; a: Destino; note?: string }) => moveWorkOrder(v.id, v.a, v.note),
    onSuccess: () => notifySuccess("Orden actualizada"),
    onError: (e: unknown) => notifyError("No se pudo cambiar la orden", mensajeError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: QK.workOrders() }),
  });

  async function conNota(id: number, a: Destino, title: string, confirmText: string) {
    const note = await askReason({ title, text: "El cliente verá esta nota.", confirmText });
    if (note !== null) mover.mutate({ id, a, note });
  }

  return (
    <section className="page-stack">
      <div className="section-heading"><div><h2>Mis órdenes</h2></div></div>
      <article className="panel">
        {isLoading ? <LoadingState>Cargando órdenes…</LoadingState>
          : error ? <ErrorState onRetry={() => void refetch()} retrying={isFetching}>No se pudieron cargar tus órdenes: {mensajeError(error)}</ErrorState>
          : ordenes.length === 0 ? (
            <EmptyState icon={ClipboardList} title="No tienes órdenes asignadas." />
          ) : (
            <div className={s.tarjetas}>
              {ordenes.map((o) => (
                <div className={s.tarjeta} key={o.id} id={`orden-${o.id}`}>
                  <div className={s.cabeza}>
                    <span className={s.titulo}>{o.number}: {o.title}</span>
                    <Insignia estado={o.status} de={ORDEN} />
                  </div>
                  <span className="muted-small">
                    {[o.client_name, o.site_name, o.site_address, o.contact_name, o.contact_phone, o.scheduled_for ? fechaCorta(o.scheduled_for) : "Sin fecha"].filter(Boolean).join(", ")}
                  </span>
                  <div className={s.fila}>
                    {o.status === "assigned" ? <button className="button button-primary button-sm" type="button" disabled={mover.isPending} onClick={() => mover.mutate({ id: o.id, a: "in_progress" })}>Iniciar</button> : null}
                    {o.status === "on_hold" ? <button className="button button-primary button-sm" type="button" disabled={mover.isPending} onClick={() => mover.mutate({ id: o.id, a: "in_progress" })}>Reanudar</button> : null}
                    {o.status === "in_progress" ? (
                      <>
                        <button className="button button-primary button-sm" type="button" disabled={mover.isPending} onClick={() => conNota(o.id, "completed", "¿Qué se hizo?", "Terminar orden")}>Terminar</button>
                        <button className="button button-secondary button-sm" type="button" disabled={mover.isPending} onClick={() => conNota(o.id, "on_hold", "¿Por qué se pausa?", "Pausar orden")}>Pausar</button>
                      </>
                    ) : null}
                    {o.status !== "cancelled" && o.status !== "pending_assignment"
                      ? <AnotarHoras destino={{ work_order_id: o.id }} nombre={`la orden ${o.number}`} /> : null}
                    <button className="button button-ghost button-sm" type="button" onClick={() => setAbierta(o)}>Ver detalle</button>
                  </div>
                </div>
              ))}
            </div>
          )}
      </article>
      <Modal isOpen={abierta !== null} title={abierta?.number} onClose={() => setAbierta(null)}>
        {abierta ? <Detalle id={abierta.id} /> : null}
      </Modal>
    </section>
  );
}
