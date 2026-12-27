"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import { Package, Server } from "lucide-react";
import Link from "next/link";

import { Goal } from "@/components/dashboard/inicio/goal";
import { Breakdown, PersonalChart, QueryNotice } from "@/components/dashboard/inicio/personal-chart";
import { armarPendientes, PendientesCliente } from "@/components/dashboard/inicio/pendientes-cliente";
import { PortalAccess } from "@/components/dashboard/inicio/personal-portal";
import { ProyectoResumen } from "@/components/portal/proyecto-resumen";
import s from "@/components/portal/portal.module.css";
import {
  getAcceptanceCases, getDevices, getProjectDocs, getProjects, getQuotes, getSupportTickets, getWorkOrders, getWorkWindows,
  type AuthUser,
} from "@/lib/api";
import { QK } from "@/lib/query-keys";

const CLOSED = new Set(["closed", "resolved", "completed", "cancelled", "canceled"]);
const PROJECTS = "/portal/projects";
const TICKETS = "/portal/tickets";
const DOCUMENTS = "/portal/documents";
const INVENTORY = "/portal/inventory";
const SERVICES = "/portal/services";
const WORK = "/portal/work-orders";
const WINDOWS = "/portal/work-windows";

function saludo(): string {
  const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Lima" }));
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
}

function hoy(): string {
  return new Date().toLocaleDateString("es-PE", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Lima" });
}

export function PortalShell() {
  return (
    <PortalAccess path="/portal">
      {(user, visible) => <ClientSummary user={user} visible={visible} />}
    </PortalAccess>
  );
}

function ClientSummary({ user, visible }: { user: AuthUser; visible: string[] }) {
  const showProjects = visible.includes(PROJECTS);
  const showTickets = visible.includes(TICKETS);
  const showDocs = visible.includes(DOCUMENTS);
  const showInventory = visible.includes(INVENTORY);
  const showServices = visible.includes(SERVICES);
  const showWork = visible.includes(WORK);
  const showWindows = visible.includes(WINDOWS);
  const projects = useQuery({
    queryKey: [...QK.projects(), "client", user.id],
    queryFn: getProjects,
    enabled: showProjects, gcTime: 0, retry: false,
  });
  const tickets = useQuery({
    queryKey: [...QK.tickets(), "client", user.id],
    queryFn: () => getSupportTickets(),
    enabled: showTickets, gcTime: 0, retry: false,
  });
  const documents = useQuery({
    queryKey: [...QK.projectDocs(), "client", user.id],
    queryFn: () => getProjectDocs({ visibility: "client", status: "active" }),
    enabled: showDocs, gcTime: 0, retry: false,
  });
  const quotes = useQuery({
    queryKey: [...QK.quotes(), "client", user.id],
    queryFn: getQuotes,
    enabled: showWork, gcTime: 0, retry: false,
  });
  const orders = useQuery({
    queryKey: [...QK.workOrders(), "client", user.id],
    queryFn: getWorkOrders,
    enabled: showWork, gcTime: 0, retry: false,
  });
  const windows = useQuery({
    queryKey: [...QK.workWindowsAll(), "client", user.id],
    queryFn: () => getWorkWindows({ window_status: "requested" }),
    enabled: showWindows, gcTime: 0, retry: false,
  });
  const devices = useQuery({
    queryKey: [...QK.devices(), "client", user.id],
    queryFn: () => getDevices({}),
    enabled: showInventory, gcTime: 0, retry: false,
  });

  const name = (user.name || user.full_name || "").split(" ")[0];
  const visibleProjects = showProjects && projects.isSuccess ? projects.data : undefined;
  const active = visibleProjects?.filter(project => !CLOSED.has(project.status.toLowerCase()));
  const names = new Map(visibleProjects?.map(project => [project.id, project.name]));
  // Las pruebas de aceptación son de cada proyecto en curso: una consulta por proyecto.
  const acceptance = useQueries({
    queries: (active ?? []).map(project => ({
      queryKey: [...QK.acceptance(project.id), "client", user.id],
      queryFn: () => getAcceptanceCases(project.id),
      gcTime: 0, retry: false,
    })),
  });
  const open = showTickets && tickets.isSuccess
    ? tickets.data.filter(ticket => !CLOSED.has(ticket.status)) : undefined;
  const waiting = open?.filter(ticket => ticket.status === "pending");
  const currentDocs = showDocs && documents.isSuccess
    ? documents.data.filter(doc => doc.enabled && !doc.expired && doc.visibility === "client" && doc.status === "active")
    : undefined;
  const toReview = currentDocs?.filter(doc => !doc.client_decision);

  const read = <T,>(show: boolean, query: { isSuccess: boolean; data?: T }) => (show && query.isSuccess ? query.data : undefined);
  const items = armarPendientes({
    cotizaciones: read(showWork, quotes),
    ordenes: read(showWork, orders),
    ventanas: read(showWindows, windows),
    pruebas: active?.flatMap((project, i) => {
      const vista = acceptance[i]?.isSuccess ? acceptance[i].data : undefined;
      return vista ? [{ proyecto: project, vista }] : [];
    }),
    documentos: currentDocs,
    tickets: waiting,
    nombres: names,
  });
  const sources = [
    { show: showWork, nombre: "las cotizaciones", query: quotes },
    { show: showWork, nombre: "las órdenes de trabajo", query: orders },
    { show: showWindows, nombre: "las ventanas de trabajo", query: windows },
    { show: showDocs, nombre: "los entregables", query: documents },
    { show: showTickets, nombre: "los tickets", query: tickets },
    { show: showProjects, nombre: "los proyectos", query: projects },
    ...(active ?? []).map((project, i) => ({ show: true, nombre: `las pruebas de ${project.name}`, query: acceptance[i] })),
  ].filter(source => source.show && source.query && !source.query.isSuccess);
  const hasPendingSources = showWork || showWindows || showDocs || showTickets || showProjects;
  const hasChart = showProjects || showTickets || showDocs;
  const hasAside = showInventory || showServices;

  return (
    <section className="page-stack">
      <header className={s.saludo}>
        <h2 className="[overflow-wrap:anywhere]">{saludo()}{name ? `, ${name}` : ""}</h2>
        <p>{hoy()}</p>
      </header>
      {hasPendingSources && <PendientesCliente items={items} completo={sources.length === 0}
        fallos={sources.map(({ nombre, query }) => ({ nombre, query }))} />}

      {active && active.length > 0 && (
        <section className={s.bloque} aria-labelledby="tus-proyectos">
          <div className={s.bloqueTitulo}>
            <h3 id="tus-proyectos">Avance de tus proyectos</h3>
            <Link href={PROJECTS}>Ver todos</Link>
          </div>
          {active.map(project => <ProyectoResumen key={project.id} proyecto={project} />)}
        </section>
      )}

      {hasChart && (
        <PersonalChart title="Resumen de tu cuenta">
          {showProjects && (visibleProjects && active ? (
            <Breakdown label="Proyectos" href={PROJECTS} empty="Todavía no tienes proyectos." groups={[
              { label: "En curso", count: active.length, tone: "primary" },
              { label: "Terminados", count: visibleProjects.length - active.length, tone: "muted" },
            ]} />
          ) : <QueryNotice name="el listado de proyectos" query={projects} />)}
          {showTickets && (open && waiting ? (
            <Breakdown label="Tickets abiertos" href={TICKETS} empty="No tienes tickets abiertos." groups={[
              { label: "Por responder", count: waiting.length, tone: "warning" },
              { label: "En atención", count: open.length - waiting.length, tone: "primary" },
            ]} />
          ) : <QueryNotice name="el listado de tickets" query={tickets} />)}
          {showDocs && (currentDocs && toReview ? (
            <Breakdown label="Entregables vigentes" href={DOCUMENTS} empty="No tienes entregables vigentes." groups={[
              { label: "Por revisar", count: toReview.length, tone: "warning" },
              { label: "Cambios pedidos", count: currentDocs.filter(doc => doc.client_decision === "changes_requested").length, tone: "muted" },
              { label: "Aprobados", count: currentDocs.filter(doc => doc.client_decision === "approved").length, tone: "success" },
            ]} />
          ) : <QueryNotice name="el listado de entregables" query={documents} />)}
        </PersonalChart>
      )}
      {showDocs && <Goal metric="client" label="Entregables por revisar" direction="max" value={toReview?.length} />}
      {!hasChart && !hasAside && !hasPendingSources && <p className={s.alDia}>No hay secciones disponibles para resumir.</p>}

      {hasAside && (
        <div className={s.bloque}>
          {showInventory && <QueryNotice name="el inventario" query={devices} />}
          <div className={s.accesos}>
            {showInventory && (
              <Link className={s.acceso} href={INVENTORY}>
                <Server size={16} aria-hidden="true" /> Equipos activos
                {devices.isSuccess && <strong>{devices.data.filter(device => device.status === "active").length}</strong>}
              </Link>
            )}
            {showServices && (
              <Link className={s.acceso} href={SERVICES}>
                <Package size={16} aria-hidden="true" /> Solicitar un servicio
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
