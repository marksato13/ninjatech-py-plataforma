"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import { useCommercialAccess } from "@/components/commercial/access";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { fechaCorta } from "@/components/ninja-dev/etiquetas";
import { diaDeLima, dinero } from "@/components/ordenes/etiquetas";
import { ESTADO_PAGO } from "@/components/tracking/hitos-de-pago";
import { getCobros } from "@/lib/api";
import { useLineas } from "@/lib/hooks/use-lineas";
import { QK } from "@/lib/query-keys";

import { clientesDe, diaDePago, enVista, ordenados, plazo, sumas, type Vista } from "./cobros";
import styles from "./cobros.module.css";

const VISTAS: [Vista, string][] = [
  ["abiertos", "Por cobrar"], ["vencidos", "Vencido"], ["proximos", "Vence en 30 días"],
  ["sin-fecha", "Sin fecha"], ["pagados", "Pagado"],
];

export default function CobrosPage() {
  return <Suspense fallback={<p role="status">Cargando cobros…</p>}><Cobros /></Suspense>;
}

function Cobros() {
  const router = useRouter();
  const params = useSearchParams();
  const { canRead } = useCommercialAccess();
  const { modo, enModo } = useLineas();
  const consulta = useQuery({ queryKey: QK.cobros(), queryFn: getCobros });

  if (consulta.isError) return (
    <div className="flex flex-wrap items-center gap-3" role="alert">
      <span className="form-error">No se pudieron cargar los cobros.</span>
      <button className="button button-secondary" type="button" onClick={() => void consulta.refetch()}>Reintentar</button>
    </div>
  );
  if (!consulta.data) return <p role="status">Cargando cobros…</p>;

  const todos = consulta.data.milestones;
  const enLinea = todos.filter((c) => enModo(c.line_id));
  const clientes = clientesDe(enLinea);
  const vista = VISTAS.find(([clave]) => clave === params.get("ver"))?.[0] ?? "abiertos";
  const cliente = clientes.find(([id]) => id === params.get("cliente"))?.[0] ?? "";
  const pedido = params.get("estado");
  const estado = vista !== "pagados" && (pedido === "pending" || pedido === "invoiced") ? pedido : "";

  function filtrar(cambios: Record<string, string>) {
    const siguiente = new URLSearchParams(params.toString());
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) siguiente.set(clave, valor);
      else siguiente.delete(clave);
    }
    router.replace(`/dashboard/cobros${siguiente.size ? `?${siguiente}` : ""}`, { scroll: false });
  }

  const hoy = diaDeLima();
  const limite = diaDeLima(30);
  const delCliente = enLinea.filter((c) => (!cliente || String(c.client_id ?? 0) === cliente)
    && (!estado || c.status === estado || c.status === "paid"));
  const visibles = ordenados(delCliente.filter((c) => enVista(c, vista, limite)), vista);
  const verCliente = canRead("clients");

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Cobros</h2>
          <p className="muted-small m-0">Los pagos de todos los proyectos. Para registrar uno o cambiar su estado, abre el proyecto.</p>
          <AvisoModo modo={modo} visibles={enLinea.length} total={todos.length} />
        </div>
      </div>

      {todos.length === 0 ? (
        <div className="empty-state" role="status">
          <p>Todavía no hay pagos registrados. Se agregan en la ficha de cada proyecto.</p>
          <Link className="button button-secondary" href="/dashboard/projects">Ir a Proyectos</Link>
        </div>
      ) : (
        <>
          <div className={styles.vistas} role="group" aria-label="Filtrar por vencimiento">
            {VISTAS.map(([clave, titulo]) => {
              const grupo = delCliente.filter((c) => enVista(c, clave, limite));
              const importes = sumas(grupo);
              return (
                <button type="button" key={clave} data-vista={clave} className="metric-card panel" aria-pressed={vista === clave}
                  onClick={() => filtrar({ ver: clave === "abiertos" ? "" : clave })}>
                  <span className={styles.titulo}>{titulo}</span>
                  <strong data-alerta={clave === "vencidos" && grupo.length > 0 ? "" : undefined}>
                    {importes.length ? importes.map(({ moneda, total }) => <span key={moneda}>{dinero(total, moneda)}</span>) : dinero(0, "PEN")}
                  </strong>
                  <span className={styles.titulo}>{grupo.length} {grupo.length === 1 ? "pago" : "pagos"}</span>
                </button>
              );
            })}
          </div>

          <div className={styles.filtros}>
            <label>
              Cliente
              <select value={cliente} onChange={(e) => filtrar({ cliente: e.target.value })}>
                <option value="">Todos los clientes</option>
                {clientes.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
              </select>
            </label>
            {vista !== "pagados" ? (
              <label>
                Estado
                <select value={estado} onChange={(e) => filtrar({ estado: e.target.value })}>
                  <option value="">Todos</option>
                  <option value="pending">Pendientes</option>
                  <option value="invoiced">Facturados</option>
                </select>
              </label>
            ) : null}
            {cliente || estado || vista !== "abiertos" ? (
              <button type="button" className="button button-ghost" onClick={() => filtrar({ ver: "", cliente: "", estado: "" })}>Limpiar filtros</button>
            ) : null}
          </div>

          {visibles.length === 0 ? <p className="empty-state" role="status">Ningún pago con estos filtros.</p> : (
            <div className="table-like">
              <div className={`table-row table-head ${styles.fila} ${styles.cabecera}`}>
                <span>Cliente</span><span>Pago</span><span>Monto</span><span>Vencimiento</span><span>Estado</span>
              </div>
              {visibles.map((c) => (
                <div className={`table-row ${styles.fila}`} key={c.id}>
                  <span className={styles.cliente}>
                    {verCliente && c.client_id
                      ? <Link className="underline" href={`/dashboard/clients/${c.client_id}?vista=payments`}>{c.client_name ?? "Cliente"}</Link>
                      : c.client_name ?? "Sin cliente"}
                  </span>
                  <span className={styles.pago}>
                    {c.title}
                    <Link className="underline" href={`/dashboard/projects/${c.project_id}`}>{c.project_name}</Link>
                  </span>
                  <strong className={styles.monto}>{dinero(c.amount, c.currency)}</strong>
                  <span className={styles.vence}>
                    {c.due_date ? fechaCorta(c.due_date) : "Sin fecha"}
                    {plazo(c, hoy) ? <span data-alerta={c.overdue ? "" : undefined}>{plazo(c, hoy)}</span> : null}
                  </span>
                  <span className={styles.estado}>
                    <span className={`badge ${ESTADO_PAGO[c.status].cls}`}>{ESTADO_PAGO[c.status].label}</span>
                    {c.paid_at ? <span className="muted-small">el {fechaCorta(diaDePago(c.paid_at))}</span> : null}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
