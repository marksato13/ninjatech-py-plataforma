"use client";

import { lazy, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, FileSpreadsheet } from "lucide-react";

import { getMisLineas, getWorkOrders } from "@/lib/api";
import { useWorkAccess } from "@/components/dashboard/inicio/use-work-access";
import { lineInMode, listMode } from "@/lib/dashboard-filters";
import { NOMBRE_MODO, useModo } from "@/lib/modo";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { QK } from "@/lib/query-keys";
import { ORDEN } from "@/components/ordenes/etiquetas";
import { Insignia } from "@/components/ordenes/piezas";
import { OpinionClientes } from "@/components/ordenes/valoracion";
import { fechaCorta, mensajeError } from "@/components/ninja-dev/etiquetas";
import s from "@/components/ordenes/ordenes.module.css";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

const ImportDialog = lazy(() => import("./import-dialog"));

export default function OrdenesPage() {
  const { access, error } = useWorkAccess();
  if (error) return <p role="alert">No se pudo comprobar tu acceso a las órdenes.</p>;
  if (!access) return <p role="status">Verificando tu acceso…</p>;
  if (!access.canRead("work-orders")) {
    return access.assignedOnly ? <Link href="/dashboard/mis-ordenes">Ver mis órdenes</Link>
      : <p role="alert">Órdenes de trabajo no está disponible para tu perfil.</p>;
  }
  const esAdmin = access.viewer.role === "admin" || access.viewer.role === "super_admin";
  const canImport = esAdmin && access.canWrite("work-orders") && access.canRead("quotes") && access.canRead("clients");
  return (
    <Suspense fallback={<LoadingState>Cargando órdenes…</LoadingState>}>
      <OrderList key={access.viewer.id} canImport={canImport} esAdmin={esAdmin} />
    </Suspense>
  );
}

function OrderList({ canImport, esAdmin }: { canImport: boolean; esAdmin: boolean }) {
  const [importing, setImporting] = useState(false);
  const params = useSearchParams();
  const router = useRouter();
  const preferred = useModo();
  const modo = listMode(preferred, params.get("line"));
  const status = params.get("status") ?? "";
  const estado = Object.hasOwn(ORDEN, status) ? status : "";
  const tecnico = estado === "pending_assignment" ? "" : params.get("technician") ?? "";
  const items = useQuery({ queryKey: QK.workOrders(), queryFn: getWorkOrders });
  const lines = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, staleTime: 60_000 });
  const loading = items.isPending || (modo !== "todo" && lines.isPending);
  const error = items.error || (modo !== "todo" && lines.error);
  const todas = !loading && !error && items.isSuccess ? items.data : [];
  const enModo = lineInMode(lines.data, modo);
  const nombreLinea = (id?: number | null) => lines.data?.find((line) => line.id === id)?.name;
  const ordenes = todas.filter((o) => enModo(o.line_id));

  function filter(next: string, technician = "", clearLine = false) {
    const search = new URLSearchParams();
    if (next) search.set("status", next);
    if (technician && next !== "pending_assignment") search.set("technician", technician);
    if (!clearLine && modo !== preferred) search.set("line", modo);
    router.push(search.size ? `/dashboard/work-orders?${search}` : "/dashboard/work-orders", { scroll: false });
  }

  const tecnicos = [...new Map(ordenes.filter((o) => o.assigned_to).map((o) => [o.assigned_to, o.assignee_name ?? ""]))];
  const visibles = ordenes.filter((o) => (!estado || o.status === estado) && (!tecnico || String(o.assigned_to) === tecnico));
  const unassigned = ordenes.filter((o) => o.status === "pending_assignment").length;
  const porCerrar = ordenes.filter((o) => o.status === "accepted").length;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Órdenes de trabajo</h2>
          {modo === preferred ? <AvisoModo modo={modo} visibles={ordenes.length} total={todas.length} />
            : <p className="muted-small">Vista {NOMBRE_MODO[modo]}</p>}
        </div>
        {canImport && (
          <button type="button" className="button button-secondary" aria-haspopup="dialog" onClick={() => setImporting(true)}>
            <FileSpreadsheet size={16} aria-hidden="true" /> Importar desde Excel
          </button>
        )}
      </div>
      {canImport && importing && (
        <Suspense fallback={<p role="status">Abriendo la importación…</p>}>
          <ImportDialog onClose={() => setImporting(false)} />
        </Suspense>
      )}
      <div className="flex flex-wrap gap-2">
        {unassigned > 0 && (
          <button className="button button-secondary button-sm" type="button" aria-pressed={estado === "pending_assignment"}
            onClick={() => filter(estado === "pending_assignment" ? "" : "pending_assignment")}>
            {unassigned === 1 ? "1 orden sin responsable" : `${unassigned} órdenes sin responsable`}
          </button>
        )}
        {porCerrar ? (
          <button className="button button-secondary button-sm" type="button" aria-pressed={estado === "accepted"} onClick={() => filter(estado === "accepted" ? "" : "accepted")}>
            {porCerrar === 1 ? "1 aceptada sin cerrar" : `${porCerrar} aceptadas sin cerrar`}
          </button>
        ) : null}
      </div>
      <div className="panel-actions">
        <select aria-label="Filtrar por estado" value={estado} onChange={(e) => filter(e.target.value, tecnico)}>
          <option value="">Todos los estados</option>
          {Object.entries(ORDEN).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
        </select>
        <select aria-label="Filtrar por responsable" value={tecnico} disabled={estado === "pending_assignment"} onChange={(e) => filter(estado, e.target.value)}>
          <option value="">Todos los responsables</option>
          {tecnicos.map(([id, nombre]) => <option key={id} value={String(id)}>{nombre}</option>)}
        </select>
        {(estado || tecnico || modo !== preferred) && (
          <button type="button" className="button button-link" onClick={() => filter("", "", true)}>Quitar filtros</button>
        )}
      </div>
      <article className="panel">
        {error ? <ErrorState onRetry={() => { if (items.isError) void items.refetch(); if (lines.isError) void lines.refetch(); }} retrying={items.isFetching || lines.isFetching}>No se pudieron cargar las órdenes: {mensajeError(error)}</ErrorState>
          : loading ? <LoadingState>Cargando órdenes…</LoadingState>
          : visibles.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title={todas.length ? "Ninguna orden con estos filtros." : "Todavía no hay órdenes."}
              description={todas.length ? undefined : "Se crean al aprobar una cotización."}
            />
          ) : (
            <div className={s.tarjetas}>
              {visibles.map((o) => (
                <div className={`${s.tarjeta} ${o.status === "accepted" ? s.alto : ""}`} key={o.id}>
                  <div className={s.cabeza}>
                    <span className={s.titulo}><Link href={`/dashboard/work-orders/${o.id}`}>{o.number}: {o.title}</Link></span>
                    <Insignia estado={o.status} de={ORDEN} />
                  </div>
                  <span className="muted-small">
                    {[o.client_name, o.site_name, o.assignee_name ?? "Sin responsable", o.scheduled_for ? fechaCorta(o.scheduled_for) : "Sin fecha"].filter(Boolean).join(", ")}
                  </span>
                  {o.external_number && <span className="muted-small">Referencia de origen {o.external_number}</span>}
                  {nombreLinea(o.line_id) ? <span className="tag">{nombreLinea(o.line_id)}</span> : null}
                </div>
              ))}
            </div>
          )}
      </article>
      {esAdmin && <OpinionClientes />}
    </section>
  );
}
