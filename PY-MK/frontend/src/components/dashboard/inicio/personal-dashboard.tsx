"use client";

import { useQuery } from "@tanstack/react-query";
import { MyServices } from "@/components/servicios/mis-servicios";
import { Goal } from "@/components/dashboard/inicio/goal";
import { diaDeLima } from "@/components/ordenes/etiquetas";
import { getAlerts, getMe, getMiAcceso, getMisMenus, getProjectTasks, getSecurityReviews, getSupportTickets, getWorkOrders } from "@/lib/api";
import { isOpenTicket } from "@/lib/dashboard-filters";
import { QK } from "@/lib/query-keys";
import { trainingDestination, workNotice } from "./gestion";
import { diaDeLimaDe, MiDia, type Asunto } from "./mi-dia";
import { Breakdown, PersonalChart, QueryNotice } from "./personal-chart";

const TASKS = "/dashboard/mis-tareas";
const ORDERS = "/dashboard/mis-ordenes";
const TICKETS = "/dashboard/support-tickets";
const REVIEWS = "/dashboard/security-reviews";

const M_TAREAS = { href: TASKS, nombre: "Mis tareas" };
const M_ORDENES = { href: ORDERS, nombre: "Mis órdenes" };
const M_TICKETS = { href: TICKETS, nombre: "Tickets" };
const M_REVISIONES = { href: REVIEWS, nombre: "Revisiones" };

export function PersonalDashboard() {
  const profile = useQuery({ queryKey: QK.me(), queryFn: getMe, staleTime: 60_000 });
  const menus = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000 });
  const access = useQuery({ queryKey: QK.myAccess(), queryFn: getMiAcceso, staleTime: 60_000, retry: false });
  if (!profile.isSuccess) return <QueryNotice name="tu perfil" query={profile} />;
  if (!menus.isSuccess) return <QueryNotice name="el menú de trabajo" query={menus} />;
  if (!access.isSuccess) return <QueryNotice name="tu nivel de acceso" query={access} />;
  if (!Number.isSafeInteger(profile.data.id) || profile.data.role !== "collaborator" ||
      menus.data.role !== profile.data.role || access.data.role !== profile.data.role) {
    return <p className="state-panel" role="alert">No se pudo verificar tu acceso al trabajo asignado.</p>;
  }
  const visible = menus.data.staff?.filter(route => {
    const level = access.data.menus[route];
    return (level === "read" || level === "write")
      && !menus.data.blocked.some(path => route === path || route.startsWith(`${path}/`));
  }) ?? [];
  const training = trainingDestination(profile.data.role, menus.data, path => access.data.menus[path]);
  const showServices = !menus.data.blocked.includes("/dashboard/services");
  return <WorkSummary showServices={showServices} viewerId={profile.data.id} visible={visible} training={training} />;
}

function WorkSummary({ viewerId, visible, training, showServices }: { showServices: boolean; viewerId: number; visible: string[]; training: string | null }) {
  const showTasks = visible.includes(TASKS);
  const showOrders = visible.includes(ORDERS);
  const showTickets = visible.includes(TICKETS);
  const showReviews = visible.includes(REVIEWS);
  // Observar la lista de la campana sin iniciar una segunda lectura.
  const feed = useQuery({ queryKey: QK.alerts(), queryFn: () => getAlerts(), enabled: false });
  const tasks = useQuery({
    queryKey: [...QK.myTasks(), "collaborator", viewerId],
    queryFn: () => getProjectTasks(),
    enabled: showTasks, gcTime: 0, retry: false,
  });
  const orders = useQuery({
    queryKey: [...QK.workOrders(), "collaborator", viewerId],
    queryFn: getWorkOrders,
    enabled: showOrders, gcTime: 0, retry: false,
  });
  const tickets = useQuery({
    queryKey: [...QK.tickets(), "collaborator", viewerId],
    queryFn: () => getSupportTickets(),
    enabled: showTickets, gcTime: 0, retry: false,
  });

  const reviews = useQuery({
    queryKey: [...QK.reviews(), "collaborator", viewerId],
    queryFn: () => getSecurityReviews(),
    enabled: showReviews, gcTime: 0, retry: false,
  });

  // Las respuestas pueden incluir otras asignaciones visibles en el módulo.
  const mine = showTasks && tasks.isSuccess
    ? tasks.data.filter(task => task.assigned_user_id === viewerId) : undefined;
  const pending = mine?.filter(task => task.status === "pending");
  const underway = mine?.filter(task => task.status === "in_progress");
  const activeOrders = showOrders && orders.isSuccess
    ? orders.data.filter(order => order.assigned_to === viewerId &&
      ["assigned", "in_progress", "on_hold"].includes(order.status)) : undefined;
  const activeTickets = showTickets && tickets.isSuccess
    ? tickets.data.filter(ticket => ticket.assigned_to === viewerId && isOpenTicket(ticket)) : undefined;

  const myReviews = showReviews && reviews.isSuccess
    ? reviews.data.filter(review => review.reviewer_user_id === viewerId &&
      ["scheduled", "in_progress"].includes(review.status)) : undefined;

  const expiring = training && feed.isSuccess ? feed.data.flatMap(alert => {
    const notice = workNotice(alert, training);
    return notice?.kind === "certification" ? [{
      key: `certification-${alert.entity_id}`, href: notice.href, title: alert.message, label: notice.label, priority: 2,
    }] : [];
  }) : [];

  // D-32 · Mi día: todo lo propio, por vencimiento (día de Lima). Tareas y tickets no tienen fecha.
  const asuntos: Asunto[] = [
    ...expiring.map(item => ({ ...item, dia: null, prioridad: item.priority, modulo: { href: item.href, nombre: "Formación" } })),
    ...(activeOrders ?? []).map(order => ({
      key: `order-${order.id}`, href: `${ORDERS}#orden-${order.id}`, title: `${order.number}: ${order.title}`,
      label: order.status === "on_hold" ? "Orden en pausa" : order.status === "in_progress" ? "Orden en curso" : "Orden por iniciar",
      dia: diaDeLimaDe(order.scheduled_for), prioridad: 1, modulo: M_ORDENES,
    })),
    ...(myReviews ?? []).map(review => ({
      key: `review-${review.id}`, href: `${REVIEWS}/${review.id}`, title: `Revisión #${review.id}`,
      label: review.status === "in_progress" ? "Revisión en curso" : "Revisión programada",
      dia: diaDeLimaDe(review.scheduled_at), prioridad: 2, modulo: M_REVISIONES,
    })),
    ...(activeTickets ?? []).map(ticket => ({
      key: `ticket-${ticket.id}`, href: `${TICKETS}?ticket=${ticket.id}`, title: ticket.title, label: `Ticket #${ticket.id}`,
      dia: null, prioridad: ticket.priority === "critical" ? 0 : ticket.priority === "high" ? 1 : 4, modulo: M_TICKETS,
    })),
    ...(underway ?? []).map(task => ({
      key: `task-${task.id}`, href: `${TASKS}?tarea=${task.id}`, title: task.title, label: "Tarea en curso",
      dia: null, prioridad: 2, modulo: M_TAREAS,
    })),
    ...(pending ?? []).map(task => ({
      key: `task-${task.id}`, href: `${TASKS}?tarea=${task.id}`, title: task.title, label: "Tarea pendiente",
      dia: null, prioridad: 3, modulo: M_TAREAS,
    })),
  ];

  return (
    <section className="page-stack">
      <header className="section-heading"><h2>Mi trabajo</h2></header>
      {showTasks || showOrders || showTickets || showReviews ? (
        <PersonalChart title="Mis asignaciones">
          {showTasks && (mine && pending && underway ? (
            <Breakdown label="Tareas internas" href={TASKS} empty="No tienes tareas asignadas." groups={[
              { label: "Pendientes", count: pending.length, tone: "warning" },
              { label: "En curso", count: underway.length, tone: "primary" },
              { label: "Hechas", count: mine.filter(task => task.status === "done").length, tone: "success" },
            ]} />
          ) : <QueryNotice name="el listado de tareas" query={tasks} />)}
          {showOrders && (activeOrders ? (
            <Breakdown label="Órdenes activas" href={ORDERS} empty="No tienes órdenes activas." groups={[
              { label: "Por iniciar", count: activeOrders.filter(order => order.status === "assigned").length, tone: "muted" },
              { label: "En curso", count: activeOrders.filter(order => order.status === "in_progress").length, tone: "primary" },
              { label: "En pausa", count: activeOrders.filter(order => order.status === "on_hold").length, tone: "warning" },
            ]} />
          ) : <QueryNotice name="el listado de órdenes" query={orders} />)}
          {showTickets && (activeTickets ? (
            <Breakdown label="Tickets a mi cargo" href={TICKETS} empty="No tienes tickets abiertos a cargo." groups={[
              { label: "Abiertos", count: activeTickets.filter(ticket => ticket.status === "open").length, tone: "muted" },
              { label: "En curso", count: activeTickets.filter(ticket => ticket.status === "in_progress").length, tone: "primary" },
              { label: "En espera", count: activeTickets.filter(ticket => ticket.status === "pending").length, tone: "warning" },
            ]} />
          ) : <QueryNotice name="el listado de tickets" query={tickets} />)}
          {showReviews && !myReviews && <QueryNotice name="el listado de revisiones" query={reviews} />}
        </PersonalChart>
      ) : !expiring.length && <p className="state-panel">No tienes módulos de trabajo visibles.</p>}
      {showTasks && <Goal metric="work" label="Tareas internas pendientes o en curso" direction="max"
        value={pending && underway ? pending.length + underway.length : undefined} />}
      {training && !feed.isSuccess && <QueryNotice name="los avisos de certificaciones" query={feed} />}
      {showServices && <MyServices viewerId={viewerId} />}
      <MiDia asuntos={asuntos} hoy={diaDeLima()} />
    </section>
  );
}
