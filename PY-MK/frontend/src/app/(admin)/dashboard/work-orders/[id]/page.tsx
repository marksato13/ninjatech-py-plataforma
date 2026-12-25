"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getWorkOrder, moveWorkOrder, type OrdenDetalle } from "@/lib/api";
import { askReason, confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { useWorkAccess } from "@/components/dashboard/inicio/use-work-access";
import { QK } from "@/lib/query-keys";
import { AsignarOrden } from "@/components/ordenes/asignar-orden";
import { ORDEN } from "@/components/ordenes/etiquetas";
import { DatosDeOrden, Historial, Insignia } from "@/components/ordenes/piezas";
import { WorkOrderProjects } from "@/components/ordenes/work-order-projects";
import { mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";
import { LoadingState } from "@/components/ui/query-state";

export default function OrdenPage() {
  const { access, error } = useWorkAccess();
  const id = Number(useParams<{ id: string }>().id);
  if (error) return <p role="alert">No se pudo comprobar tu acceso a la orden.</p>;
  if (!access) return <p role="status">Verificando tu acceso…</p>;
  if ((!access.canRead("work-orders") && !access.assignedOnly) || !Number.isSafeInteger(id) || id < 1)
    return <p role="alert">La orden no está disponible para tu perfil.</p>;
  return <OrderDetail key={`${access.viewer.id}-${id}`} id={id} access={access} />;
}

function OrderDetail({ id, access }: { id: number; access: NonNullable<ReturnType<typeof useWorkAccess>["access"]> }) {
  const qc = useQueryClient();
  const { data: o, isLoading, error } = useQuery({
    queryKey: QK.workOrder(id), queryFn: () => getWorkOrder(id), retry: false,
    // Releer al volver a la ventana no debe pisar la asignación a medias.
    refetchOnWindowFocus: false,
  });
  const guardar = (v: OrdenDetalle) => {
    qc.setQueryData(QK.workOrder(v.id), v);
    void qc.invalidateQueries({ queryKey: QK.workOrders() });
    void qc.invalidateQueries({ queryKey: QK.alerts() });
  };
  const mover = useMutation({
    mutationFn: (v: { a: "accepted" | "closed" | "cancelled"; note?: string }) => moveWorkOrder(id, v.a, v.note),
    onSuccess: (v) => { notifySuccess("Orden actualizada"); guardar(v); },
    onError: (e: unknown) => {
      notifyError("No se pudo cambiar la orden", mensajeError(e));
      void qc.invalidateQueries({ queryKey: QK.workOrder(id) });
    },
  });

  async function cancelar() {
    const note = await askReason({ title: "¿Por qué se cancela?", text: "El cliente verá este motivo.", confirmText: "Cancelar la orden", cancelText: "Volver" });
    if (note !== null) mover.mutate({ a: "cancelled", note });
  }
  async function aceptar() {
    const note = await askReason({
      title: "El cliente dio su conformidad por otro medio", text: "Anota quién la dio, cuándo y cómo.", confirmText: "Registrar conformidad",
    });
    if (note !== null) mover.mutate({ a: "accepted", note });
  }
  async function cerrar() {
    if (await confirmAction({ title: "¿Cerrar la orden?", text: "Una orden cerrada ya no cambia.", confirmText: "Cerrar orden" })) mover.mutate({ a: "closed" });
  }

  if (isLoading) return <LoadingState>Cargando orden…</LoadingState>;
  if (error || !o) return <p className="form-error" role="alert">No se pudo cargar la orden: {mensajeError(error) ?? "no existe"}</p>;

  if (access.assignedOnly && o.assigned_to !== access.viewer.id)
    return <p role="alert">La orden no está disponible para tu perfil.</p>;
  const canEdit = access.canWrite("work-orders");
  const canAssign = canEdit && access.canRead("users");

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <Link className="link-inline" href={access.assignedOnly ? "/dashboard/mis-ordenes" : "/dashboard/work-orders"}>
            {access.assignedOnly ? "Mis órdenes" : "Órdenes de trabajo"}
          </Link>
          <h2>{o.number}: {o.title}</h2>
        </div>
        <Insignia estado={o.status} de={ORDEN} />
      </div>
      <article className="panel" style={{ display: "grid", gap: 16 }}>
        <DatosDeOrden o={o} />
        {canAssign && (o.status === "pending_assignment" || o.status === "assigned") ? <AsignarOrden key={`${o.id}-${o.assigned_to}`} o={o} onCambio={guardar} /> : null}
        {canEdit ? <div className={s.fila}>
          {o.status === "completed" ? <button className="button button-primary button-sm" type="button" disabled={mover.isPending} onClick={aceptar}>Registrar conformidad</button> : null}
          {o.status === "accepted" ? <button className="button button-primary button-sm" type="button" disabled={mover.isPending} onClick={cerrar}>Cerrar orden</button> : null}
          {o.status === "pending_assignment" || o.status === "assigned" ? (
            <button className="button button-ghost button-sm" type="button" disabled={mover.isPending} onClick={cancelar}>Cancelar orden</button>
          ) : null}
        </div> : null}
      </article>
      {access.canRead("projects") && (
        <WorkOrderProjects key={o.id} orderId={o.id} clientId={o.client_id} canEdit={canEdit && access.canWrite("projects")} />
      )}
      <Historial eventos={o.events} de={ORDEN} />
    </section>
  );
}
