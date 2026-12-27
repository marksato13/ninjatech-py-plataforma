"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { AltaTicket } from "@/components/tickets/bandeja/alta";
import { SLA_HOURS, TICKET_VIEWS, matchesStatus, motivo, viewLabel } from "@/components/tickets/bandeja/datos";
import { TicketDesdeHallazgo } from "@/components/tickets/bandeja/desde-hallazgo";
import { DetalleTicket } from "@/components/tickets/bandeja/detalle";
import { FiltrosTickets, type FiltrosBandeja } from "@/components/tickets/bandeja/filtros";
import { ImportarExportar } from "@/components/tickets/bandeja/importacion";
import { ListaTickets, PestanasEstado } from "@/components/tickets/bandeja/lista";
import { ResumenTickets } from "@/components/tickets/bandeja/resumen";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { Modal } from "@/components/ui/modal";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import {
  deleteSupportTicket, getClients, getClientSystems, getMisLineas, getSupportTicket, getSupportTickets, getUsers,
  type DashboardClient, type DashboardUser, type SupportTicketDetail, type SupportTicketItem, type TicketKind,
} from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { lineInMode, listUrl, reportRange, ticketInMode, ticketStats } from "@/lib/dashboard-filters";
import { useBulkSelection } from "@/lib/hooks/use-bulk-selection";
import { useClientScope, useDashboardList } from "@/lib/hooks/use-dashboard-list";
import { NOMBRE_MODO } from "@/lib/modo";
import { QK } from "@/lib/query-keys";
import { positiveId } from "@/lib/task-evidence";

export default function SupportTicketsPage() {
  return <Suspense fallback={<p role="status">Cargando tickets…</p>}><TicketRoute /></Suspense>;
}

function TicketRoute() {
  const requested = positiveId(useSearchParams().get("ticket"));
  return <TicketInbox key={requested} requested={requested} />;
}

function TicketInbox({ requested }: { requested: number | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const currentUser = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin = currentUser?.role === "admin" || isSuperAdmin;
  const list = useDashboardList(TICKET_VIEWS, "open");
  const { mode: modo, status: activeStatus } = list;
  const [filters, setFilters] = useState<FiltrosBandeja>({ client_id: "", priority: "", date_from: "", date_to: "" });
  const [kindFilter, setKindFilter] = useState<"" | TicketKind>("");
  const [createOpen, setCreateOpen] = useState(false);
  const [fromFindingOpen, setFromFindingOpen] = useState(false);
  const [draft, setDetail] = useState<SupportTicketDetail | null>(null);

  // Un ticket pedido por enlace (?ticket=) se abre al cargar.
  const fromTask = useQuery({
    queryKey: [...QK.ticket(requested ?? 0), currentUser?.id],
    queryFn: () => getSupportTicket(requested!),
    enabled: requested !== null && Boolean(currentUser),
    retry: false,
  });
  const detail = draft ?? (requested && fromTask.isSuccess ? fromTask.data : null);

  const period = reportRange(filters.date_from, filters.date_to);
  const ticketFilters = { ...period, client_id: filters.client_id ? Number(filters.client_id) : undefined, priority: filters.priority || undefined };
  const hasFilters = Object.values(ticketFilters).some(Boolean);
  const ticketQuery = useQuery<SupportTicketItem[]>({
    queryKey: QK.tickets(hasFilters ? ticketFilters : undefined), queryFn: () => getSupportTickets(ticketFilters), enabled: period !== null,
  });
  const clientQuery = useQuery<DashboardClient[]>({ queryKey: QK.clients(), queryFn: getClients, enabled: list.canReadClients });
  const clients = list.canReadClients ? clientQuery.data ?? [] : [];
  const lines = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, staleTime: 60_000 });
  const scope = useClientScope(clients, modo, list.canReadProjects);
  const { data: users = [] } = useQuery<DashboardUser[]>({ queryKey: QK.users(), queryFn: () => getUsers(), enabled: isAdmin });
  const { data: systems } = useQuery({ queryKey: QK.clientSystems(), queryFn: () => getClientSystems() });

  const partial = modo !== "todo" && (!list.canReadProjects || !list.canReadClients);
  const loading = ticketQuery.isPending || (modo !== "todo" && (list.accessPending || scope.pending || lines.isPending || (list.canReadClients && clientQuery.isPending)));
  const failed = ticketQuery.isError || (modo !== "todo" && (scope.error || lines.isError || (list.canReadClients && clientQuery.isError)));
  // Una lectura para toda la bandeja. Los totales, las pestañas y las filas comparten filtros.
  const all = !period || loading || failed ? [] : ticketQuery.data ?? [];
  const inMode = all.filter((ticket) => ticketInMode(ticket, lineInMode(lines.data, modo), scope.matches));
  const filtered = kindFilter ? inMode.filter((ticket) => (ticket.kind ?? "incidencia") === kindFilter) : inMode;
  const tickets = filtered.filter((ticket) => matchesStatus(ticket, activeStatus));
  const stats = !period || loading || failed ? null : ticketStats(filtered);
  // La descarga acepta solo un estado por solicitud y no filtra por tipo ni por línea.
  const exportFilters = { ...ticketFilters, ticket_status: activeStatus === "unresolved" ? undefined : activeStatus };
  const bulk = useBulkSelection(tickets.map((t) => t.id));

  const load = () => queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
  function retry() {
    void ticketQuery.refetch();
    if (lines.isError) void lines.refetch();
    if (clientQuery.isError) void clientQuery.refetch();
  }
  function closeDetail() {
    setDetail(null);
    if (requested) router.replace(listUrl("/dashboard/support-tickets", params.toString(), "ticket", ""), { scroll: false });
  }
  async function openTicket(id: number) {
    try { setDetail(await getSupportTicket(id)); }
    catch (err) { notifyError("No se pudo abrir el ticket", motivo(err)); }
  }
  async function handleBulkDelete() {
    const confirmed = await confirmDelete({
      title: `¿Eliminar ${bulk.count} ticket${bulk.count === 1 ? "" : "s"}?`,
      text: "Esta acción eliminará los tickets seleccionados permanentemente y no se puede deshacer.",
    });
    if (!confirmed) return;
    const ids = [...bulk.selected];
    const results = await Promise.allSettled(ids.map((id) => deleteSupportTicket(id)));
    const failedCount = results.filter((r) => r.status === "rejected").length;
    bulk.clear();
    load();
    if (failedCount > 0) notifyError("Algunos tickets no se pudieron eliminar", `${failedCount} de ${ids.length} fallaron`);
    else notifySuccess("Tickets eliminados");
  }
  const nombres = {
    cliente: (id: number) => clients.find((item) => item.id === id)?.company_name || `Cliente ${id}`,
    linea: (id?: number | null) => lines.data?.find((line) => line.id === id)?.name,
    sistema: (id?: number | null) => (id ? systems?.systems.find((s) => s.id === id)?.name ?? `Sistema #${id}` : null),
    usuario: (id?: number | null) => (!id ? "-" : users.find((item) => item.id === id)?.full_name ?? (id === currentUser?.id ? "Tú" : "Asignado")),
  };

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Bandeja de tickets</h2>
          {list.localLine ? (
            <button className="button button-ghost button-sm" type="button" onClick={list.clearLine}>Quitar filtro de {NOMBRE_MODO[modo]}</button>
          ) : <AvisoModo modo={modo} visibles={inMode.length} total={all.length} />}
          {partial && !list.accessPending && <p className="muted-small" role="status">El filtro de línea considera solo las fuentes disponibles con tu acceso.</p>}
        </div>
      </div>

      {stats ? <ResumenTickets stats={stats} /> : null}

      <article className="panel filters-panel">
        <FiltrosTickets filtros={filters} onFiltros={(cambio) => setFilters((current) => ({ ...current, ...cambio }))} tipo={kindFilter} onTipo={setKindFilter}
          clientes={clients} puedeVerClientes={list.canReadClients} periodoValido={period !== null} />
        <div className="panel-actions">
          <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>Crear ticket</button>
          <button className="button button-secondary" type="button" onClick={() => setFromFindingOpen(true)}>Desde hallazgo</button>
          {isAdmin && <ImportarExportar filtros={exportFilters} periodoValido={period !== null} onImportado={load} />}
        </div>
        {isAdmin && (!exportFilters.ticket_status || kindFilter || modo !== "todo") && (
          <p className="muted-small">El Excel incluye {exportFilters.ticket_status ? `el estado «${viewLabel(activeStatus)}»` : "todos los estados"}, todas las líneas y ambos tipos de ticket.</p>
        )}
      </article>

      <PestanasEstado tickets={filtered} activo={activeStatus} onEstado={list.setStatus} />
      <p className="muted-small">
        «Sin resolver» reúne los abiertos, en progreso y pendientes. El plazo por prioridad es de {SLA_HOURS.critical} h para crítica, {SLA_HOURS.high} h para alta, {SLA_HOURS.medium} h para media y {SLA_HOURS.low} h para baja.
      </p>
      {isSuperAdmin && (
        <BulkActionBar count={bulk.count} itemLabel="ticket" onClear={bulk.clear}
          actions={[{ label: "Eliminar", variant: "danger", icon: <Trash2 size={14} />, onClick: handleBulkDelete }]} />
      )}
      <ListaTickets tickets={tickets} estado={activeStatus} periodo={period !== null} cargando={loading} fallo={Boolean(failed)} onReintentar={retry}
        onAbrir={openTicket} onCrear={() => setCreateOpen(true)} seleccion={isSuperAdmin ? bulk : null} nombres={nombres} />

      <AltaTicket abierto={createOpen} onCerrar={() => setCreateOpen(false)} onCreado={load} clientes={clients} usuarios={users} esAdmin={isAdmin} />
      <TicketDesdeHallazgo abierto={fromFindingOpen} onCerrar={() => setFromFindingOpen(false)} onCreado={load} nombreCliente={nombres.cliente} />

      {requested && !detail && (
        <Modal isOpen title="Detalle del ticket" onClose={closeDetail}>
          {fromTask.isError ? <p role="alert">El ticket no está disponible.{" "}
            <button type="button" className="button button-ghost" onClick={() => void fromTask.refetch()}>Reintentar</button>
          </p> : <p role="status">Cargando ticket…</p>}
        </Modal>
      )}
      <Modal isOpen={!!detail} title={detail ? `Ticket #${detail.id}` : "Detalle"} onClose={closeDetail}>
        {detail ? (
          <DetalleTicket ticket={detail} onCambio={setDetail} onGuardado={load} onEliminado={() => { closeDetail(); load(); }} usuarios={users}
            permisos={{ esAdmin: isAdmin, esSuperAdmin: isSuperAdmin, veProyectos: list.canReadProjects }} expandirTareas={requested === detail.id} nombres={nombres} />
        ) : null}
      </Modal>
    </section>
  );
}
