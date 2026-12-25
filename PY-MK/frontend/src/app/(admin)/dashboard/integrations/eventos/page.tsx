"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { SearchX, ShieldAlert } from "lucide-react";

import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import { EmptyState } from "@/components/ui/empty-state";
import { GraficoBarras } from "@/components/ui/grafico-barras";
import { Pagination } from "@/components/ui/pagination";
import { cveTone } from "@/components/ui/severity";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { getClients, getSecurityEvents, getSecurityEventSummary, type SecurityEventItem, type SecurityEventSummary } from "@/lib/api";
import { rutaDisponible } from "@/lib/capsulas";
import { getSeverityLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { LoadingState } from "@/components/ui/query-state";

const PAGE_SIZE = 25;
const COLUMNAS = "!grid-cols-[96px_minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_128px]";
const SIN_FILTROS = { client_id: "", severity: "", category: "", source_tool: "", days: "" };
const TIPOS: Record<string, string> = {
  authentication: "Acceso",
  intrusion_detection: "Intrusión",
  malware: "Malware",
  network_traffic: "Red",
};
const FUENTES: Record<string, string> = { wazuh: "Wazuh", pfsense: "pfSense", fortigate: "FortiGate" };
const FILTROS = [
  { campo: "severity", nombre: "Gravedad", todos: "Todas", opciones: ["critical", "high", "medium", "low", "info"].map((v) => [v, getSeverityLabel(v)]) },
  { campo: "category", nombre: "Tipo", todos: "Todos", opciones: Object.entries(TIPOS) },
  { campo: "source_tool", nombre: "Fuente", todos: "Todas", opciones: Object.entries(FUENTES) },
  { campo: "days", nombre: "Periodo", todos: "Todo lo guardado", opciones: [["1", "Hoy"], ["7", "Últimos 7 días"], ["30", "Últimos 30 días"]] },
] as const;

const hora = new Intl.DateTimeFormat("es-PE", {
  day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Lima",
});

function Evento({ evento }: { evento: SecurityEventItem }) {
  const extra = Object.entries(evento.extra);
  // El servidor guarda la hora en UTC y no lo indica.
  const cuando = `${evento.occurred_at}Z`;
  return (
    <li className={`table-row items-start ${COLUMNAS} max-[900px]:!grid-cols-1`}>
      <span><SeverityBadge tone={cveTone(evento.severity)}>{getSeverityLabel(evento.severity)}</SeverityBadge></span>
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <strong>{evento.rule_name}</strong>
        <span className="muted-small block">
          {TIPOS[evento.category] ?? evento.category} · {FUENTES[evento.source_tool] ?? evento.source_tool}
          {evento.is_simulated ? " · Dato de ejemplo" : ""}
        </span>
        {extra.length > 0 ? (
          <details className="mt-1">
            <summary className="muted-small cursor-pointer">Datos de la consola</summary>
            <dl className="muted-small m-0 mt-1">
              {extra.map(([clave, valor]) => (
                <div className="flex flex-wrap gap-x-2" key={clave}>
                  <dt>{clave}</dt>
                  <dd className="m-0">{typeof valor === "object" ? JSON.stringify(valor) : String(valor)}</dd>
                </div>
              ))}
            </dl>
          </details>
        ) : null}
      </div>
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <span className="min-[901px]:hidden">Origen: </span>{evento.source_ip ?? "Sin IP"}
        <span className="muted-small block">
          {evento.device_id
            ? <Link className="underline" href={`/dashboard/devices?buscar=${encodeURIComponent(evento.device_hostname ?? "")}`}>{evento.device_hostname}</Link>
            : "Sin equipo relacionado"}
        </span>
      </div>
      <div className="min-w-0 [overflow-wrap:anywhere]">
        {evento.client_name ?? "Sin cliente"}
        <span className="muted-small block">
          <Link className="underline" href={`/dashboard/integrations/${evento.integration_id}`}>{evento.integration_name}</Link>
        </span>
      </div>
      <time dateTime={cuando}>{hora.format(new Date(cuando))}</time>
    </li>
  );
}

function Resumen({ resumen, dias }: { resumen: SecurityEventSummary; dias: string }) {
  const periodo = dias === "1" ? "Hoy" : `Últimos ${dias} días`;
  return (
    <div className="split-grid">
      {dias === "1" ? null : (
        <GraficoBarras
          forma="columnas"
          titulo="Eventos por día"
          descripcion={`${periodo}, con los filtros de arriba`}
          unidad="Eventos"
          datos={resumen.by_day.map(({ date, count }) => ({ nombre: date.split("-").reverse().slice(0, 2).join("/"), valor: count }))}
        />
      )}
      <article className="panel">
        <div className="panel-head"><h3>Reglas más repetidas</h3></div>
        <p className="muted-small mt-0">{periodo}, con los filtros de arriba</p>
        <ol className="m-0 list-none p-0">
          {resumen.top_rules.map((regla) => (
            <li className="flex items-baseline justify-between gap-4 border-t border-[color:var(--line)] py-2" key={`${regla.source_tool}:${regla.rule_id}:${regla.rule_name}`}>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {regla.rule_name}
                <span className="muted-small block">{FUENTES[regla.source_tool] ?? regla.source_tool}{regla.rule_id ? ` · regla ${regla.rule_id}` : ""}</span>
              </span>
              <strong className="tabular-nums">{regla.count}<span className="sr-only"> eventos</span></strong>
            </li>
          ))}
        </ol>
      </article>
    </div>
  );
}

export default function SecurityEventsPage() {
  // Va con la cápsula de telemetría, como Integraciones.
  if (!rutaDisponible("/dashboard/integrations/eventos")) notFound();
  const [filtros, setFiltros] = useState(SIN_FILTROS);
  const [page, setPage] = useState(1);
  const filtrado = Object.values(filtros).some(Boolean);
  const consulta = { ...filtros, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };

  const { data: clients = [], isError: clientsError } = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  const { data, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: QK.securityEvents(consulta),
    queryFn: () => getSecurityEvents(consulta),
    placeholderData: keepPreviousData,
  });
  // Sin periodo, la lista enseña todo lo guardado y el resumen, el último mes.
  const delResumen = { ...filtros, days: filtros.days || "30" };
  const { data: resumen, isError: resumenError } = useQuery({
    queryKey: QK.securityEventSummary(delResumen),
    queryFn: () => getSecurityEventSummary(delResumen),
  });
  const eventos = data?.items ?? [];

  function filtrar(cambio: Partial<typeof SIN_FILTROS>) {
    setFiltros({ ...filtros, ...cambio });
    setPage(1);
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Eventos de seguridad</h2>
        </div>
        <Link className="button button-secondary" href="/dashboard/integrations">Volver a Integraciones</Link>
      </div>

      {resumen?.simulated || eventos.some((evento) => evento.is_simulated) ? (
        <AvisoSimulado>Los eventos marcados como ejemplo no vienen de un equipo real. No los uses para decidir ni los entregues al cliente.</AvisoSimulado>
      ) : null}

      <article className="panel filters-panel">
        <div className="flex flex-wrap items-end gap-4">
          <label className="form-field min-w-0 flex-[1_1_200px]">
            <span className="form-label">Cliente</span>
            <select className="input" value={filtros.client_id} onChange={(e) => filtrar({ client_id: e.target.value })}>
              <option value="">Todos</option>
              {clients.map((client) => <option key={client.id} value={String(client.id)}>{client.company_name}</option>)}
            </select>
          </label>
          {FILTROS.map(({ campo, nombre, todos, opciones }) => (
            <label className="form-field min-w-0 flex-[1_1_150px]" key={campo}>
              <span className="form-label">{nombre}</span>
              <select className="input" value={filtros[campo]} onChange={(e) => filtrar({ [campo]: e.target.value })}>
                <option value="">{todos}</option>
                {opciones.map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
              </select>
            </label>
          ))}
        </div>
        {clientsError ? <p className="state-error mb-0" role="alert">No se pudo cargar la lista de clientes.</p> : null}
      </article>

      {resumenError && !isError ? <p className="state-panel state-error" role="alert">No se pudo cargar el resumen. La lista de abajo sigue disponible.</p> : null}
      {resumen && resumen.total > 0 && !isError ? <Resumen resumen={resumen} dias={delResumen.days} /> : null}

      {isLoading ? <LoadingState>Cargando eventos…</LoadingState> : null}
      {isError ? (
        <div className="state-panel state-error flex flex-wrap items-center justify-between gap-3" role="alert">
          <span>No se pudieron cargar los eventos. Esto no significa que no haya ninguno.</span>
          <button className="button button-secondary" type="button" onClick={() => refetch()}>Reintentar</button>
        </div>
      ) : null}
      {data && !isError && eventos.length === 0 ? (
        filtrado
          ? <EmptyState icon={SearchX} title="Ningún evento con estos filtros" action={{ label: "Quitar filtros", onClick: () => filtrar(SIN_FILTROS) }} />
          : <EmptyState icon={ShieldAlert} title="Todavía no hay eventos" description="Aparecen aquí al recoger datos de una consola en Integraciones." />
      ) : null}
      {!isError && eventos.length > 0 ? (
        <article className="panel" aria-busy={isPlaceholderData}>
          <div className="panel-head"><h3>{data?.total === 1 ? "1 evento" : `${data?.total} eventos`}</h3></div>
          <div className="table-like">
            <div aria-hidden="true" className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}>
              <span>Gravedad</span><span>Evento</span><span>Origen y equipo</span><span>Cliente y consola</span><span>Fecha</span>
            </div>
            <ul className="m-0 list-none p-0">
              {eventos.map((evento) => <Evento evento={evento} key={evento.id} />)}
            </ul>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onChange={setPage} />
        </article>
      ) : null}
    </section>
  );
}
