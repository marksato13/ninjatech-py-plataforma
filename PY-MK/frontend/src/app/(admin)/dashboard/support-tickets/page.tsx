"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { IncidentProject } from "@/components/tasks/incident-project";
import { LinkedTasks } from "@/components/tasks/linked-tasks";
import { positiveId } from "@/lib/task-evidence";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { isOpenTicket, lineInMode, listUrl, reportRange, ticketInMode, ticketStats, utcMillis } from "@/lib/dashboard-filters";
import { useClientScope, useDashboardList } from "@/lib/hooks/use-dashboard-list";
import { NOMBRE_MODO } from "@/lib/modo";

import {
  createSupportTicket,
  createSupportTicketEvent,
  createTicketFromFinding,
  DashboardClient,
  DashboardUser,
  deleteSupportTicket,
  exportSupportTicketsXlsx,
  getClients,
  getClientSystems,
  getSecurityReview,
  getSecurityReviews,
  getSupportTicket,
  getSupportTickets,
  getMisLineas,
  getUsers,
  importSupportTickets,
  SecurityReviewDetail,
  SecurityReviewItem,
  SupportTicketDetail,
  SupportTicketItem,
  TicketKind,
  updateSupportTicket,
} from "@/lib/api";
import { AvisoGarantia, BadgeFase, BadgeTipo, CambioEquipo } from "@/components/tickets/solicitud-cambio";
import { AlertTriangle, CheckCircle2, Clock, Inbox, Ticket as TicketIcon, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { eventoTicket } from "@/components/portal/etiquetas";
import { Modal } from "@/components/ui/modal";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { useBulkSelection } from "@/lib/hooks/use-bulk-selection";
import { QK } from "@/lib/query-keys";

const statuses = ["open", "in_progress", "pending", "resolved", "closed"];

const ticketViews = ["unresolved", ...statuses];
const viewLabel = (value: string) => value === "unresolved" ? "Sin resolver" : getTicketStatusLabel(value);
const matchesStatus = (ticket: SupportTicketItem, status: string) =>
  status === "unresolved" ? isOpenTicket(ticket) : ticket.status === status;

const SLA_HOURS: Record<string, number> = { critical: 4, high: 8, medium: 24, low: 72 };

function isOverdue(ticket: SupportTicketItem): boolean {
  if (!isOpenTicket(ticket)) return false;
  const sla = SLA_HOURS[ticket.priority];
  if (!sla || !ticket.opened_at) return false;
  const hoursOpen = (Date.now() - utcMillis(ticket.opened_at)) / 3600000;
  return hoursOpen > sla;
}

function hoursOpen(ticket: SupportTicketItem): string {
  if (!ticket.opened_at) return "—";
  const end = isOpenTicket(ticket) ? Date.now() : ticket.closed_at ? utcMillis(ticket.closed_at) : NaN;
  const h = Math.floor((end - utcMillis(ticket.opened_at)) / 3600000);
  if (!Number.isFinite(h) || h < 0) return "—";
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export default function SupportTicketsPage() {
  return <Suspense fallback={<p role="status">Cargando tickets…</p>}><TicketRoute /></Suspense>;
}

function TicketRoute() {
  const requested = positiveId(useSearchParams().get("ticket"));
  return <TicketInbox key={requested} requested={requested} />;
}

function TicketInbox({ requested }: { requested: number | null }) {
  const router = useRouter();
  const currentUser  = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin      = currentUser?.role === "admin" || isSuperAdmin;
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const list = useDashboardList(ticketViews, "open");
  const { mode: modo, status: activeStatus } = list;
  const [filters, setFilters] = useState({ client_id: "", priority: "", date_from: "", date_to: "" });
  const [draft, setDetail] = useState<SupportTicketDetail | null>(null);
  const fromTask = useQuery({
    queryKey: [...QK.ticket(requested ?? 0), currentUser?.id],
    queryFn: () => getSupportTicket(requested!),
    enabled: requested !== null && Boolean(currentUser),
    retry: false,
  });
  const detail = draft ?? (requested && fromTask.isSuccess ? fromTask.data : null);
  function closeDetail() {
    setDetail(null);
    if (requested) router.replace(listUrl("/dashboard/support-tickets", params.toString(), "ticket", ""), { scroll: false });
  }
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ client_id: "", title: "", priority: "medium", category: "support", assigned_to: "", description: "", kind: "incidencia" as TicketKind, system_id: "" });
  // 35-P-03: incidencias (algo falla) y solicitudes de cambio (algo nuevo).
  const [kindFilter, setKindFilter] = useState<"" | TicketKind>("");
  const [fromFindingOpen, setFromFindingOpen] = useState(false);
  const [findingReviewId, setFindingReviewId] = useState<number | null>(null);
  const [findingId, setFindingId] = useState<number | null>(null);
  const [findingPriority, setFindingPriority] = useState("medium");
  const [findingSaving, setFindingSaving] = useState(false);

  const period = reportRange(filters.date_from, filters.date_to);
  const ticketFilters = {
    ...period,
    client_id: filters.client_id ? Number(filters.client_id) : undefined,
    priority: filters.priority || undefined,
  };
  const hasFilters = Object.values(ticketFilters).some(Boolean);
  const ticketQuery = useQuery<SupportTicketItem[]>({
    queryKey: QK.tickets(hasFilters ? ticketFilters : undefined),
    queryFn: () => getSupportTickets(ticketFilters),
    enabled: period !== null,
  });
  const clientQuery = useQuery<DashboardClient[]>({
    queryKey: QK.clients(), queryFn: getClients, enabled: list.canReadClients,
  });
  const clients = list.canReadClients ? clientQuery.data ?? [] : [];
  const lines = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, staleTime: 60_000 });
  const nombreLinea = (id?: number | null) => lines.data?.find(line => line.id === id)?.name;
  const matchesLine = lineInMode(lines.data, modo);
  const scope = useClientScope(clients, modo, list.canReadProjects);
  const partial = modo !== "todo" && (!list.canReadProjects || !list.canReadClients);
  const loading = ticketQuery.isPending || (modo !== "todo" && (
    list.accessPending || scope.pending || lines.isPending || (list.canReadClients && clientQuery.isPending)
  ));
  const failed = ticketQuery.isError || (modo !== "todo" && (
    scope.error || lines.isError || (list.canReadClients && clientQuery.isError)
  ));

  // Una lectura para toda la bandeja. Los totales, las pestañas y las filas comparten filtros.
  const all = !period || loading || failed ? [] : ticketQuery.data ?? [];
  const inMode = all.filter(ticket => ticketInMode(ticket, matchesLine, scope.matches));
  const filtered = kindFilter ? inMode.filter(ticket => (ticket.kind ?? "incidencia") === kindFilter) : inMode;
  const tickets = filtered.filter(ticket => matchesStatus(ticket, activeStatus));
  const stats = !period || loading || failed ? null : ticketStats(filtered);
  // La descarga acepta solo un estado por solicitud y no filtra por tipo ni por línea.
  const exportFilters = { ...ticketFilters, ticket_status: activeStatus === "unresolved" ? undefined : activeStatus };

  // Nombres de los sistemas para la etiqueta de cada fila, y los del cliente elegido al crear.
  const { data: todosLosSistemas } = useQuery({ queryKey: QK.clientSystems(), queryFn: () => getClientSystems() });
  const nombreSistema = (id?: number | null) => (id ? todosLosSistemas?.systems.find((s) => s.id === id)?.name ?? `Sistema #${id}` : null);
  const { data: sistemasDelForm } = useQuery({
    queryKey: QK.clientSystems(Number(form.client_id) || undefined),
    queryFn: () => getClientSystems(Number(form.client_id)),
    enabled: createOpen && !!form.client_id,
  });

  const bulk = useBulkSelection(tickets.map((t) => t.id));

  async function handleBulkDelete() {
    const confirmed = await confirmDelete({
      title: `¿Eliminar ${bulk.count} ticket${bulk.count === 1 ? "" : "s"}?`,
      text: "Esta acción eliminará los tickets seleccionados permanentemente y no se puede deshacer.",
    });
    if (!confirmed) return;
    const ids = [...bulk.selected];
    const results = await Promise.allSettled(ids.map((id) => deleteSupportTicket(id)));
    const failed = results.filter((r) => r.status === "rejected").length;
    bulk.clear();
    load();
    if (failed > 0) notifyError("Algunos tickets no se pudieron eliminar", `${failed} de ${ids.length} fallaron`);
    else notifySuccess("Tickets eliminados");
  }

  const { data: users = [] } = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
    enabled: isAdmin,
  });

  // ── From-finding: data sources ────────────────────────────────────────────
  const { data: allReviews = [] } = useQuery<SecurityReviewItem[]>({
    queryKey: QK.reviews({}),
    queryFn: () => getSecurityReviews({}),
    enabled: fromFindingOpen,
  });
  const { data: reviewDetail = null } = useQuery<SecurityReviewDetail | null>({
    queryKey: ["security-review", findingReviewId, "detail"],
    queryFn: () => (findingReviewId ? getSecurityReview(findingReviewId) : Promise.resolve(null)),
    enabled: !!findingReviewId,
  });

  async function handleCreateFromFinding() {
    if (!findingId) return;
    setFindingSaving(true);
    try {
      await createTicketFromFinding(findingId, { priority: findingPriority });
      notifySuccess("Ticket creado desde hallazgo");
      load();
      setFromFindingOpen(false);
      setFindingReviewId(null);
      setFindingId(null);
      setFindingPriority("medium");
    } catch (err) {
      notifyError("No se pudo crear", err instanceof Error ? err.message : undefined);
    } finally {
      setFindingSaving(false);
    }
  }

  function load() {
    queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
  }

  function clientName(clientId: number) {
    return clients.find((item) => item.id === clientId)?.company_name || `Cliente ${clientId}`;
  }

  function userName(userId?: number | null) {
    if (!userId) return "-";
    return users.find((item) => item.id === userId)?.full_name ?? (userId === currentUser?.id ? "Tú" : "Asignado");
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Bandeja de tickets</h2>
          {list.localLine ? (
            <button className="button button-ghost button-sm" type="button" onClick={list.clearLine}>
              Quitar filtro de {NOMBRE_MODO[modo]}
            </button>
          ) : <AvisoModo modo={modo} visibles={inMode.length} total={all.length} />}
          {partial && !list.accessPending && (
            <p className="muted-small" role="status">El filtro de línea considera solo las fuentes disponibles con tu acceso.</p>
          )}
        </div>
      </div>

      {/* El resumen abarca todos los estados. */}
      {stats ? (
        <div className="metrics-grid">
          <article className="metric-card panel">
            <div className="row-center">
              <TicketIcon size={16} style={{ color: "var(--primary)", opacity: 0.7 }} />
              <span className="eyebrow m-0">Tickets totales</span>
            </div>
            <strong style={{ fontSize: "2rem" }}>{stats.total}</strong>
            <span className="muted-small">
              {stats.open_count} sin resolver · {stats.closed_count} resueltos o cerrados
            </span>
          </article>

          <article className="metric-card panel">
            <div className="row-center">
              <AlertTriangle size={16} style={{ color: "var(--warning)", opacity: 0.7 }} />
              <span className="eyebrow m-0">Sin resolver</span>
            </div>
            <strong style={{ fontSize: "2rem", color: stats.open_count > 0 ? "var(--warning)" : "var(--success)" }}>
              {stats.open_count}
            </strong>
            <span className="muted-small">
              {stats.by_priority.critical ? `${stats.by_priority.critical} críticos · ` : ""}
              {stats.by_priority.high ? `${stats.by_priority.high} altos` : "sin prioridad alta"}
            </span>
          </article>

          <article className="metric-card panel">
            <div className="row-center">
              <CheckCircle2 size={16} style={{ color: "var(--success)", opacity: 0.7 }} />
              <span className="eyebrow m-0">Resueltos o cerrados</span>
            </div>
            <strong style={{ fontSize: "2rem", color: "var(--success)" }}>{stats.closed_count}</strong>
            <span className="muted-small">
              {stats.total > 0 ? `${Math.round((stats.closed_count / stats.total) * 100)}% del total` : "—"}
            </span>
          </article>

          <article className="metric-card panel">
            <div className="row-center">
              <Clock size={16} style={{ color: "var(--primary)", opacity: 0.7 }} />
              <span className="eyebrow m-0">Tiempo medio</span>
            </div>
            <strong style={{ fontSize: "2rem" }}>
              {stats.avg_resolution_hours != null ? `${stats.avg_resolution_hours}h` : "—"}
            </strong>
            <span className="muted-small">Resolución promedio</span>
          </article>
        </div>
      ) : null}

      <article className="panel filters-panel">
        <div className="filtros-tickets">
          <label>Cliente<select value={filters.client_id} disabled={!list.canReadClients} onChange={(e) => setFilters((current) => ({ ...current, client_id: e.target.value }))}><option value="">Todos</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}</select></label>
          <label>Prioridad<select value={filters.priority} onChange={(e) => setFilters((current) => ({ ...current, priority: e.target.value }))}><option value="">Todas</option>{["low", "medium", "high", "critical"].map((item) => <option key={item} value={item}>{getSeverityLabel(item)}</option>)}</select></label>
          <label>Tipo<select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as "" | TicketKind)}><option value="">Incidencias y cambios</option><option value="incidencia">Solo incidencias</option><option value="cambio">Solo solicitudes de cambio</option></select></label>
          <label>Desde<input type="date" aria-invalid={!period} max={filters.date_to || undefined} value={filters.date_from} onChange={(e) => setFilters((current) => ({ ...current, date_from: e.target.value }))} /></label>
          <label>Hasta<input type="date" aria-invalid={!period} min={filters.date_from || undefined} value={filters.date_to} onChange={(e) => setFilters((current) => ({ ...current, date_to: e.target.value }))} /></label>
        </div>
        <div className="panel-actions">
          <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>Crear ticket</button>
          <button className="button button-secondary" type="button" onClick={() => setFromFindingOpen(true)}>Desde hallazgo</button>
          {isAdmin && <button className="button button-ghost" type="button" disabled={!period} onClick={() => exportSupportTicketsXlsx(exportFilters).catch((err) => notifyError("No se pudo exportar", err instanceof Error ? err.message : undefined))}>Exportar XLSX</button>}
          {isAdmin && <label className="button button-secondary">Importar XLSX<input hidden type="file" accept=".xlsx,.xls" onChange={async (e) => { if (!e.target.files?.[0]) return; try { const result = await importSupportTickets(e.target.files[0]); notifySuccess(`Importados: ${result.created}`); load(); } catch (err) { notifyError("No se pudo importar", err instanceof Error ? err.message : undefined); } }} /></label>}
        </div>
        {isAdmin && (!exportFilters.ticket_status || kindFilter || modo !== "todo") && (
          <p className="muted-small">
            El Excel incluye {exportFilters.ticket_status ? `el estado «${viewLabel(activeStatus)}»` : "todos los estados"}, todas las líneas y ambos tipos de ticket.
          </p>
        )}
      </article>
      <div className="tab-list" role="group" aria-label="Estado del ticket">
        {ticketViews.map((s) => {
          const matching = filtered.filter(ticket => matchesStatus(ticket, s));
          const count = matching.length;
          const overdueCount = matching.filter(isOverdue).length;
          return (
            <button key={s} className={`tab ${activeStatus === s ? "tab-active" : ""}`} type="button" aria-pressed={activeStatus === s} onClick={() => list.setStatus(s)}>
              {viewLabel(s)}
              {count > 0 && <span className="pill" style={{ marginLeft: 6 }}>{count}</span>}
              {overdueCount > 0 && <span style={{ marginLeft: 6, fontSize: "0.75rem", fontWeight: 700 }}>{overdueCount} fuera de plazo</span>}
            </button>
          );
        })}
      </div>

      <p className="muted-small">
        «Sin resolver» reúne los abiertos, en progreso y pendientes. El plazo por prioridad es de {SLA_HOURS.critical} h para crítica, {SLA_HOURS.high} h para alta, {SLA_HOURS.medium} h para media y {SLA_HOURS.low} h para baja.
      </p>
      {isSuperAdmin && (
        <BulkActionBar
          count={bulk.count}
          itemLabel="ticket"
          onClear={bulk.clear}
          actions={[{ label: "Eliminar", variant: "danger", icon: <Trash2 size={14} />, onClick: handleBulkDelete }]}
        />
      )}
      <article className="panel">
        <div className="table-like">
          {stats && <p className="muted-small" role="status">{viewLabel(activeStatus)} · {tickets.length} {tickets.length === 1 ? "ticket" : "tickets"}</p>}
          <div className="table-row table-row-tickets table-head">
            {isSuperAdmin ? (
              <input type="checkbox" checked={bulk.allSelected} onChange={bulk.toggleAll} aria-label="Seleccionar todos los tickets" />
            ) : <span />}
            <span>ID</span><span>Título</span><span>Cliente</span><span>Prioridad</span><span>Tiempo abierto</span><span>Estado</span>
          </div>
          {!period ? <p className="form-error" role="alert">La fecha final debe ser igual o posterior a la inicial.</p>
            : failed ? <p className="form-error" role="alert">No se pudieron cargar los tickets o sus líneas.</p>
            : loading ? <p role="status">Cargando tickets…</p>
            : tickets.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="Sin coincidencias"
              description={`No hay tickets en «${viewLabel(activeStatus)}» con los filtros elegidos.`}
              action={{ label: "Crear ticket", onClick: () => setCreateOpen(true) }}
            />
          ) : (
            tickets.map((ticket) => {
              const overdue = isOverdue(ticket);
              return (
                <div className="table-row table-row-tickets" key={ticket.id} style={{ borderLeft: overdue ? "3px solid var(--danger)" : "3px solid transparent" }}>
                  {isSuperAdmin ? (
                    <input type="checkbox" checked={bulk.isSelected(ticket.id)} onChange={() => bulk.toggle(ticket.id)} aria-label={`Seleccionar ticket ${ticket.id}`} />
                  ) : <span />}
                  <span className="muted-small">#{ticket.id}</span>
                  <span style={{ display: "grid", gap: 4, minWidth: 0 }}>
                    <button className="button button-ghost" type="button" style={{ textAlign: "left", fontSize: "0.88rem", justifySelf: "start" }} onClick={async () => {
                      try {
                        setDetail(await getSupportTicket(ticket.id));
                      } catch (err) {
                        notifyError("No se pudo abrir el ticket", err instanceof Error ? err.message : undefined);
                      }
                    }}>
                      {ticket.title}
                    </button>
                    <span style={{ display: "flex", flexWrap: "wrap", gap: 4, paddingLeft: 12 }}>
                      <BadgeTipo kind={ticket.kind} />
                      {nombreLinea(ticket.line_id) ? <span className="tag">{nombreLinea(ticket.line_id)}</span> : null}
                      {nombreSistema(ticket.system_id) ? <span className="badge badge-draft">{nombreSistema(ticket.system_id)}</span> : null}
                      {ticket.kind === "cambio" ? <BadgeFase ticket={ticket} /> : <AvisoGarantia ticket={ticket} />}
                    </span>
                  </span>
                  <span className="muted-small">{clientName(ticket.client_id)}</span>
                  <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
                  <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    {overdue ? (
                      <span className="badge badge-rejected" style={{ fontSize: "0.68rem" }}>Fuera de plazo · {hoursOpen(ticket)}</span>
                    ) : (
                      <span className="muted-small">{hoursOpen(ticket)}</span>
                    )}
                  </span>
                  <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
                </div>
              );
            })
          )}
        </div>
      </article>

      <Modal isOpen={createOpen} title="Crear ticket" onClose={() => setCreateOpen(false)}>
        <div className="entity-form">
          <select aria-label="Cliente" value={form.client_id} onChange={(e) => setForm((current) => ({ ...current, client_id: e.target.value, system_id: "" }))}><option value="">Cliente</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}</select>
          <select aria-label="Tipo" value={form.kind} onChange={(e) => setForm((current) => ({ ...current, kind: e.target.value as TicketKind }))}>
            <option value="incidencia">Incidencia: algo falla</option>
            <option value="cambio">Solicitud de cambio: algo nuevo sobre un sistema</option>
          </select>
          {form.client_id ? (
            <select aria-label="Sistema" value={form.system_id} onChange={(e) => setForm((current) => ({ ...current, system_id: e.target.value }))}>
              <option value="">{(sistemasDelForm?.systems.length ?? 0) > 0 ? (form.kind === "cambio" ? "Sistema sobre el que se pide el cambio" : "Sistema afectado (opcional)") : "El cliente no tiene sistemas registrados"}</option>
              {(sistemasDelForm?.systems ?? []).filter((s) => s.status !== "retirado").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : null}
          <input value={form.title} onChange={(e) => setForm((current) => ({ ...current, title: e.target.value }))} placeholder="Título" />
          <textarea value={form.description} onChange={(e) => setForm((current) => ({ ...current, description: e.target.value }))} placeholder="Descripción" rows={4} />
          <select aria-label="Prioridad" value={form.priority} onChange={(e) => setForm((current) => ({ ...current, priority: e.target.value }))}>{["low","medium","high","critical"].map((item) => <option key={item} value={item}>{getSeverityLabel(item)}</option>)}</select>
          <select aria-label="Categoría" value={form.category} onChange={(e) => setForm((current) => ({ ...current, category: e.target.value }))}><option value="support">Soporte</option><option value="incident">Incidente</option><option value="request">Solicitud</option><option value="maintenance">Mantenimiento</option></select>
          {isAdmin && <select aria-label="Responsable" value={form.assigned_to} onChange={(e) => setForm((current) => ({ ...current, assigned_to: e.target.value }))}><option value="">Asignado a</option>{users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}</select>}
          <button className="button button-primary" type="button" disabled={!form.client_id || !form.title || (form.kind === "cambio" && !form.system_id)} onClick={async () => { if (!form.client_id || !form.title) return; if (form.kind === "cambio" && !form.system_id) return; try { await createSupportTicket({ client_id: Number(form.client_id), title: form.title, description: form.description || null, category: form.category, priority: form.priority, assigned_to: form.assigned_to ? Number(form.assigned_to) : null, kind: form.kind, system_id: form.system_id ? Number(form.system_id) : null }); notifySuccess(form.kind === "cambio" ? "Solicitud de cambio creada" : "Ticket creado"); setCreateOpen(false); setForm((current) => ({ ...current, title: "", description: "", system_id: "" })); queryClient.invalidateQueries({ queryKey: ["tickets"] }); } catch (err) { notifyError("No se pudo crear", err instanceof Error ? err.message : undefined); } }}>Guardar</button>
        </div>
      </Modal>

      {/* P-03: crear ticket desde hallazgo */}
      <Modal isOpen={fromFindingOpen} title="Crear ticket desde hallazgo" onClose={() => { setFromFindingOpen(false); setFindingReviewId(null); setFindingId(null); }}>
        <div className="entity-form">
          <label style={{ display: "grid", gap: 6, fontSize: "0.78rem", color: "var(--muted)" }}>
            Revisión de seguridad
            <select
              value={findingReviewId ?? ""}
              onChange={(e) => { setFindingReviewId(e.target.value ? Number(e.target.value) : null); setFindingId(null); }}
            >
              <option value="">— Selecciona una revisión —</option>
              {allReviews.filter((r) => (r.findings_count ?? 0) > 0).map((r) => (
                <option key={r.id} value={r.id}>
                  #{r.id} · {clientName(r.client_id)} · {r.findings_count} hallazgo{(r.findings_count ?? 0) !== 1 ? "s" : ""}
                </option>
              ))}
            </select>
          </label>
          {findingReviewId && reviewDetail ? (
            <label style={{ display: "grid", gap: 6, fontSize: "0.78rem", color: "var(--muted)" }}>
              Hallazgo
              <select
                value={findingId ?? ""}
                onChange={(e) => setFindingId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">— Selecciona un hallazgo —</option>
                {(reviewDetail.findings || []).map((f) => (
                  <option key={f.id} value={f.id}>
                    [{getSeverityLabel(f.severity)}] {f.title.slice(0, 70)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {findingId ? (
            <label style={{ display: "grid", gap: 6, fontSize: "0.78rem", color: "var(--muted)" }}>
              Prioridad del ticket
              <select value={findingPriority} onChange={(e) => setFindingPriority(e.target.value)}>
                {["low", "medium", "high", "critical"].map((item) => <option key={item} value={item}>{getSeverityLabel(item)}</option>)}
              </select>
            </label>
          ) : null}
          <div className="panel-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={!findingId || findingSaving}
              onClick={handleCreateFromFinding}
            >
              {findingSaving ? "Creando…" : "Crear ticket"}
            </button>
            <button className="button button-ghost" type="button" onClick={() => { setFromFindingOpen(false); setFindingReviewId(null); setFindingId(null); }}>
              Cancelar
            </button>
          </div>
        </div>
      </Modal>

      {requested && !detail && (
        <Modal isOpen title="Detalle del ticket" onClose={closeDetail}>
          {fromTask.isError ? <p role="alert">El ticket no está disponible.{" "}
            <button type="button" className="button button-ghost" onClick={() => void fromTask.refetch()}>Reintentar</button>
          </p> : <p role="status">Cargando ticket…</p>}
        </Modal>
      )}
      <Modal isOpen={!!detail} title={detail ? `Ticket #${detail.id}` : "Detalle"} onClose={closeDetail}>
        {detail ? <div className="page-stack">
          <strong className="[overflow-wrap:anywhere]">{detail.title}</strong>
          {isAdmin && list.canReadProjects && detail.kind === "incidencia" && (
            <IncidentProject key={detail.id} ticketId={detail.id} clientId={detail.client_id} />
          )}
          <LinkedTasks kind="ticket" id={detail.id} expanded={requested === detail.id} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}><BadgeTipo kind={detail.kind} />{nombreSistema(detail.system_id) ? <span className="badge badge-draft">{nombreSistema(detail.system_id)}</span> : null}<AvisoGarantia ticket={detail} /></div>{detail.description ? <p className="doc-summary" style={{ margin: 0 }}>{detail.description}</p> : null}{detail.kind === "cambio" ? <CambioEquipo key={detail.id} ticket={detail} esAdmin={isAdmin} onActualizado={(t) => setDetail({ ...detail, ...t })} /> : null}<div className="card-meta"><div><span className="card-label">Cliente</span><span>{clientName(detail.client_id)}</span></div><div><span className="card-label">Asignado</span><span>{userName(detail.assigned_to)}</span></div><div><span className="card-label">Apertura</span><span>{detail.opened_at}</span></div><div><span className="card-label">Resolución</span><span>{detail.resolution || "-"}</span></div></div><div className="entity-form"><select aria-label="Estado" value={detail.status} onChange={(e) => setDetail({ ...detail, status: e.target.value })}>{statuses.map((item) => <option key={item} value={item}>{getTicketStatusLabel(item)}</option>)}</select>{isAdmin && <select aria-label="Responsable" value={detail.assigned_to || ""} onChange={(e) => setDetail({ ...detail, assigned_to: e.target.value ? Number(e.target.value) : null })}><option value="">Sin asignar</option>{users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}</select>}<textarea value={detail.resolution || ""} onChange={(e) => setDetail({ ...detail, resolution: e.target.value })} rows={3} placeholder="Resolución" /><button className="button button-primary" type="button" onClick={async () => { try { const updated = await updateSupportTicket(detail.id, { status: detail.status, assigned_to: detail.assigned_to, resolution: detail.resolution }); setDetail({ ...detail, ...updated }); load(); } catch (err) { notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined); } }}>Guardar cambios</button><button className="button button-secondary" type="button" onClick={async () => { const event = await createSupportTicketEvent(detail.id, { event_type: "manual_note", notes: "Seguimiento manual" }); setDetail({ ...detail, events: [...detail.events, event] }); }}>Agregar evento</button>{isSuperAdmin && <button className="button button-danger button-sm" type="button" onClick={async () => { const confirmed = await confirmDelete({ title: `¿Eliminar Ticket #${detail.id}?`, text: "Esta acción no se puede deshacer." }); if (!confirmed) return; try { await deleteSupportTicket(detail.id); notifySuccess("Ticket eliminado"); closeDetail(); load(); } catch (err) { notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined); } }}>Eliminar ticket</button>}</div><div className="table-like"><div className="table-row table-head"><span>Evento</span><span>Detalle</span><span>Fecha</span></div>{detail.events.map((event) => <div className="table-row" key={event.id}><span>{eventoTicket(event.event_type)}</span><span>{event.notes || `${event.from_status || ""} ${event.to_status || ""}`}</span><span>{event.created_at}</span></div>)}</div></div> : null}
      </Modal>
    </section>
  );
}
