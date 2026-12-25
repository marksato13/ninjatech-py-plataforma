"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, FileBarChart2, Server, Shield, Ticket, TrendingUp } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

import {
  ClientContactItem,
  ClientServiceItem,
  ClientSiteItem,
  DashboardClient,
  DeviceItem,
  exportConsolidatedReportPdf,
  getClient,
  getClientContacts,
  getClientPayments,
  getClientQuotes,
  getClientServices,
  getClientSites,
  getDevices,
  getIntegrations,
  getProjects,
  getSecurityReviews,
  getServices,
  getSupportTickets,
  IntegrationItem,
  SecurityReviewItem,
  ServiceItem,
  SupportTicketItem,
  createClientSite,
  updateClientSite,
  deleteClientSite,
  createClientContact,
  updateClientContact,
  deleteClientContact,
  createClientService,
  updateClientService,
  deleteClientService,
} from "@/lib/api";
import { useCommercialAccess } from "@/components/commercial/access";
import { plural } from "./cifras";
import { CotizacionesCliente, PagosDelCliente, TarjetasComerciales } from "./panel-comercial";
import { consolaConectada, estadoConsola, fechaCorta } from "@/lib/consolas";
import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import { capsulaActiva } from "@/lib/capsulas";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { formatClientStatus, getStatusBadgeClass } from "@/lib/role-utils";
import { getDeviceStatusLabel, getReviewStatusLabel, getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { AccesoCliente } from "@/components/dashboard/acceso-cliente";
import { ClientProjects } from "@/components/dashboard/client-projects";
import { SistemasLista } from "@/components/ninja-dev/sistemas-lista";

// Las consolas (integrations) y la puntuacion por host son de la capsula de
// telemetria. Apagada, sus rutas no existen en el backend: no se consultan ni se
// muestra lo que depende de ellas.
const TELEMETRIA = capsulaActiva("telemetria");

type TabKey = "resumen" | "info" | "sites" | "contacts" | "services" | "quotes" | "payments" | "access" | "integrations" | "inventory" | "sistemas" | "projects" | "tickets" | "reviews";

/** Cinco secciones en una sola fila. Las que reúnen varias vistas las muestran debajo. */
const secciones: { label: string; vistas: { key: TabKey; label: string }[] }[] = [
  { label: "Resumen", vistas: [{ key: "resumen", label: "Resumen" }] },
  { label: "Datos", vistas: [
    { key: "info",         label: "Empresa" },
    { key: "sites",        label: "Sedes" },
    { key: "contacts",     label: "Contactos" },
    { key: "access",       label: "Acceso" },
  ] },
  { label: "Comercial", vistas: [
    { key: "quotes",       label: "Cotizaciones" },
    { key: "payments",     label: "Pagos" },
    { key: "services",     label: "Servicios" },
  ] },
  { label: "Proyectos", vistas: [
    { key: "projects",     label: "Proyectos" },
    // 35-P-01: lo que Ninja Dev le construyo o le mantiene.
    { key: "sistemas",     label: "Sistemas" },
  ] },
  { label: "Soporte", vistas: [
    { key: "tickets",      label: "Tickets" },
    { key: "inventory",    label: "Inventario" },
    ...(TELEMETRIA ? [{ key: "integrations" as TabKey, label: "Consolas" }] : []),
    { key: "reviews",      label: "Revisiones" },
  ] },
];

export default function ClientDetailPage() {
  const params = useParams();
  const clientId = Number(params?.id);
  // La vista va en la dirección: al volver de una cotización o un proyecto se conserva.
  const selectedTab = useSearchParams().get("vista") as TabKey | null;
  const setActiveTab = (tab: TabKey) =>
    window.history.replaceState(null, "", tab === "resumen" ? window.location.pathname : `?vista=${tab}`);
  const { viewer, canRead, canWrite, has } = useCommercialAccess();
  const puedeEditar = canWrite("clients");
  const visible: Record<TabKey, boolean> = {
    resumen: true, info: true, sites: true, contacts: true,
    services: canRead("services"), projects: canRead("projects"), quotes: canRead("quotes"),
    // El colaborador ve proyectos, pero no lo que cobra la empresa: el servidor responde 403.
    payments: canRead("projects") && viewer.role !== "collaborator",
    access: puedeEditar && canWrite("users"), integrations: TELEMETRIA && canRead("integrations"),
    inventory: canRead("devices"), sistemas: canRead("systems"),
    tickets: canRead("tickets"), reviews: canRead("reviews"),
  };
  const activeTab = selectedTab && Object.hasOwn(visible, selectedTab) && visible[selectedTab] ? selectedTab : "resumen";
  const menu = secciones.map((s) => ({ ...s, vistas: s.vistas.filter((v) => visible[v.key]) })).filter((s) => s.vistas.length);
  const seccion = menu.find((s) => s.vistas.some((v) => v.key === activeTab));
  const canExport = has("reports.export") && canRead("reports") && canRead("integrations")
    && visible.reviews && visible.inventory && visible.tickets;
  const [exportingPdf, setExportingPdf]       = useState(false);
  const [deviceTypeFilter, setDeviceTypeFilter] = useState("");
  const [ticketStatusFilter, setTicketStatusFilter] = useState("");
  const [ticketPriorityFilter, setTicketPriorityFilter] = useState("");

  const { data: client = null, isLoading: clientLoading, error: clientError } = useQuery<DashboardClient | null>({
    queryKey: QK.client(clientId),
    queryFn: () => getClient(clientId),
    enabled: !!clientId,
  });

  const { data: sites = [], isError: sitesError } = useQuery<ClientSiteItem[]>({
    queryKey: QK.clientSites(clientId),
    queryFn: () => getClientSites(clientId),
    enabled: !!client && activeTab === "sites",
  });

  const { data: contacts = [], isError: contactsError } = useQuery<ClientContactItem[]>({
    queryKey: QK.clientContacts(clientId),
    queryFn: () => getClientContacts(clientId),
    enabled: !!client && activeTab === "contacts",
  });

  const { data: clientServices = [], isError: clientServicesError } = useQuery<ClientServiceItem[]>({
    queryKey: QK.clientServices(clientId),
    queryFn: () => getClientServices(clientId),
    enabled: !!client && visible.services && (activeTab === "resumen" || activeTab === "services"),
  });

  const { data: integrations = [], isError: integrationsError } = useQuery<IntegrationItem[]>({
    queryKey: QK.integrations(clientId),
    queryFn: () => getIntegrations(clientId),
    enabled: !!client && visible.integrations && (activeTab === "resumen" || activeTab === "integrations"),
  });

  const { data: devices = [], isError: devicesError } = useQuery<DeviceItem[]>({
    queryKey: QK.devices({ client_id: clientId }),
    queryFn: () => getDevices({ client_id: clientId }),
    enabled: !!client && visible.inventory && (activeTab === "resumen" || activeTab === "inventory"),
  });

  const { data: tickets = [], isError: ticketsError } = useQuery<SupportTicketItem[]>({
    queryKey: QK.tickets({ client_id: clientId }),
    queryFn: () => getSupportTickets({ client_id: clientId }),
    enabled: !!client && visible.tickets && (activeTab === "resumen" || activeTab === "tickets"),
  });

  const pagos = useQuery({
    queryKey: QK.clientPayments(clientId),
    queryFn: () => getClientPayments(clientId),
    enabled: !!client && visible.payments && (activeTab === "resumen" || activeTab === "payments"),
  });

  const cotizaciones = useQuery({
    queryKey: QK.clientQuotes(clientId),
    queryFn: () => getClientQuotes(clientId),
    enabled: !!client && visible.quotes && (activeTab === "resumen" || activeTab === "quotes"),
  });

  const proyectos = useQuery({
    queryKey: QK.projects(),
    queryFn: getProjects,
    enabled: !!client && visible.projects && activeTab === "resumen",
    select: (todos) => todos.filter((p) => p.client_id === clientId),
  });

  const { data: reviews = [], isError: reviewsError } = useQuery<SecurityReviewItem[]>({
    queryKey: QK.reviews({ client_id: clientId }),
    queryFn: () => getSecurityReviews({ client_id: clientId }),
    enabled: !!client && activeTab === "reviews",
  });

  const { data: services = [], isError: servicesError } = useQuery<ServiceItem[]>({
    queryKey: QK.services(),
    queryFn: () => getServices(),
    enabled: !!client && activeTab === "services",
  });

  // Local override states for inline editing (mutations still use local state)
  const [localSites, setLocalSites] = useState<ClientSiteItem[] | null>(null);
  const [localContacts, setLocalContacts] = useState<ClientContactItem[] | null>(null);
  const [localClientServices, setLocalClientServices] = useState<ClientServiceItem[] | null>(null);

  const activeSites = localSites ?? sites;
  const activeContacts = localContacts ?? contacts;
  const activeClientServices = localClientServices ?? clientServices;

  const setSites = (updater: ClientSiteItem[] | ((prev: ClientSiteItem[]) => ClientSiteItem[])) => {
    setLocalSites((prev) => typeof updater === "function" ? updater(prev ?? sites) : updater);
  };
  const setContacts = (updater: ClientContactItem[] | ((prev: ClientContactItem[]) => ClientContactItem[])) => {
    setLocalContacts((prev) => typeof updater === "function" ? updater(prev ?? contacts) : updater);
  };
  const setClientServices = (updater: ClientServiceItem[] | ((prev: ClientServiceItem[]) => ClientServiceItem[])) => {
    setLocalClientServices((prev) => typeof updater === "function" ? updater(prev ?? clientServices) : updater);
  };

  const loading = clientLoading;
  const error = clientError ? (clientError instanceof Error ? clientError.message : "No se pudo cargar el cliente") : "";

  async function saveSite(site: ClientSiteItem) {
    try {
      const updated = await updateClientSite(site.id, site);
      setSites((current) => current.map((item) => (item.id === site.id ? updated : item)));
      notifySuccess("Sede actualizada");
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    }
  }

  async function addSite() {
    if (!clientId) return;
    try {
      const created = await createClientSite({ client_id: clientId, name: "Nueva sede", status: "active" });
      setSites((current) => [...current, created]);
    } catch (err) {
      notifyError("No se pudo crear sede", err instanceof Error ? err.message : undefined);
    }
  }

  async function removeSite(siteId: number) {
    const confirmed = await confirmDelete({ title: "¿Eliminar esta sede?", text: "Se eliminará de la ficha del cliente." });
    if (!confirmed) return;
    try {
      await deleteClientSite(siteId);
      setSites((current) => current.filter((item) => item.id !== siteId));
      notifySuccess("Eliminado");
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  async function saveContact(contact: ClientContactItem) {
    try {
      const updated = await updateClientContact(contact.id, contact);
      setContacts((current) => current.map((item) => (item.id === contact.id ? updated : item)));
      notifySuccess("Contacto actualizado");
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    }
  }

  async function addContact() {
    if (!clientId) return;
    try {
      const created = await createClientContact({ client_id: clientId, name: "Nuevo contacto", is_primary: false });
      setContacts((current) => [...current, created]);
    } catch (err) {
      notifyError("No se pudo crear contacto", err instanceof Error ? err.message : undefined);
    }
  }

  async function removeContact(contactId: number) {
    const confirmed = await confirmDelete({ title: "¿Eliminar este contacto?", text: "Se eliminará de la ficha del cliente." });
    if (!confirmed) return;
    try {
      await deleteClientContact(contactId);
      setContacts((current) => current.filter((item) => item.id !== contactId));
      notifySuccess("Eliminado");
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  async function addClientService(serviceId: number) {
    if (!clientId || !serviceId) return;
    try {
      const created = await createClientService({ client_id: clientId, service_id: serviceId, starts_at: null, ends_at: null });
      setClientServices((current) => [...current, created]);
    } catch (err) {
      notifyError("No se pudo vincular servicio", err instanceof Error ? err.message : undefined);
    }
  }

  async function saveClientService(item: ClientServiceItem) {
    try {
      const updated = await updateClientService(item.id, { starts_at: item.starts_at, ends_at: item.ends_at });
      setClientServices((current) => current.map((entry) => (entry.id === item.id ? updated : entry)));
      notifySuccess("Servicio actualizado");
    } catch (err) {
      notifyError("No se pudo actualizar servicio", err instanceof Error ? err.message : undefined);
    }
  }

  async function removeClientService(itemId: number) {
    const confirmed = await confirmDelete({ title: "¿Eliminar este servicio del cliente?", text: "Dejará de figurar como contratado." });
    if (!confirmed) return;
    try {
      await deleteClientService(itemId);
      setClientServices((current) => current.filter((item) => item.id !== itemId));
      notifySuccess("Eliminado");
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  function serviceName(serviceId: number) {
    return services.find((item) => item.id === serviceId)?.title || `Servicio ${serviceId}`;
  }

  async function handleExportPdf() {
    setExportingPdf(true);
    try {
      await exportConsolidatedReportPdf({ client_id: clientId });
      notifySuccess("PDF generado");
    } catch (err) {
      notifyError("No se pudo generar el PDF", err instanceof Error ? err.message : undefined);
    } finally {
      setExportingPdf(false);
    }
  }

  if (loading) return <div className="state-panel">Cargando cliente...</div>;
  if (error || !client) return <div className="state-panel state-error" role="alert">{error || "Cliente no encontrado"}</div>;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Cliente</p>
          <h2>{client.company_name}</h2>
        </div>
        <div className="panel-actions">
          <Link className="button button-ghost" href="/dashboard/clients">Volver</Link>
          <span className={`badge ${getStatusBadgeClass(client.commercial_status)}`}>{formatClientStatus(client.commercial_status)}</span>
          {canExport && <button
            className="button button-secondary"
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            style={{ gap: 6 }}
          >
            <FileBarChart2 size={14} />
            {exportingPdf ? "Generando…" : "Descargar PDF"}
          </button>}
        </div>
      </div>

      <div className="grid gap-2">
        <div className="tab-list tab-list--fila" role="group" aria-label="Secciones del cliente">
          {menu.map((s) => (
            <button key={s.label} className={`tab ${s === seccion ? "tab-active" : ""}`} type="button" aria-pressed={s === seccion}
              onClick={() => { if (s !== seccion) setActiveTab(s.vistas[0].key); }}>
              {s.label}
            </button>
          ))}
        </div>
        {seccion && seccion.vistas.length > 1 ? (
          <div className="subtab-list" role="group" aria-label={`Vistas de ${seccion.label}`}>
            {seccion.vistas.map((v) => (
              <button key={v.key} className="subtab" type="button" aria-pressed={activeTab === v.key} onClick={() => setActiveTab(v.key)}>
                {v.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {activeTab === "resumen" ? (() => {
        const hoy = new Date().toLocaleDateString("en-CA");
        const fallos = [visible.inventory && devicesError && "los equipos", visible.tickets && ticketsError && "los tickets", visible.services && clientServicesError && "los servicios"].filter(Boolean).join(", ");
        const openTickets = (visible.tickets ? tickets : []).filter((t) => t.status === "open" || t.status === "in_progress" || t.status === "pending");
        const activeIntegrations = integrations.filter(consolaConectada).length;
        const pendingDevices = (visible.inventory ? devices : []).filter((d) => d.status === "pending_review").length;
        const expiredServices = (visible.services ? activeClientServices : []).filter((s) => s.ends_at && s.ends_at < hoy).length;
        const avisos = [
          openTickets.length > 0 && plural(openTickets.length, "ticket abierto", "tickets abiertos"),
          pendingDevices > 0 && plural(pendingDevices, "activo pendiente", "activos pendientes"),
          expiredServices > 0 && plural(expiredServices, "servicio vencido", "servicios vencidos"),
        ].filter(Boolean);
        return (
          <>
            {fallos ? <p className="form-error" role="alert">No se pudieron cargar {fallos}. Las cifras con «—» no están disponibles.</p> : null}
            {avisos.length > 0 && (
              <div style={{
                display: "flex", alignItems: "center", gap: 10,
                padding: "12px 18px", borderRadius: 12,
                background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.28)",
                color: "var(--text)", fontSize: "0.88rem", fontWeight: 600,
              }}>
                <AlertTriangle size={16} aria-hidden="true" style={{ color: "var(--danger)", flexShrink: 0 }} />
                {avisos.join(" · ")}
              </div>
            )}
            <TarjetasComerciales onAbrir={setActiveTab}
              pagos={visible.payments ? pagos : undefined}
              cotizaciones={visible.quotes ? cotizaciones : undefined}
              proyectos={visible.projects ? proyectos : undefined} />
            {!visible.inventory && !visible.tickets && !visible.services && !visible.integrations && !visible.projects && !visible.quotes &&
              <p className="muted-small">Consulta la información del cliente, sus sedes y contactos en las pestañas.</p>}
            <div className="metrics-grid">
              {visible.inventory && <article className="metric-card panel">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Server size={16} style={{ color: "var(--primary)", opacity: 0.7 }} />
                  <span className="eyebrow" style={{ margin: 0 }}>Equipos registrados</span>
                </div>
                <strong style={{ fontSize: "2rem", color: devices.length > 0 ? "var(--success)" : "var(--muted)" }}>
                  {devicesError ? "—" : devices.length}
                </strong>
                <span style={{ color: pendingDevices > 0 ? "var(--warning)" : "var(--muted)", fontSize: "0.8rem", fontWeight: pendingDevices > 0 ? 600 : 400 }}>
                  {devicesError ? "Sin datos" : pendingDevices > 0 ? `${pendingDevices} pendientes de revisión` : "Sin pendientes"}
                </span>
              </article>}

              {visible.tickets && <article className="metric-card panel">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Ticket size={16} style={{ color: "var(--warning)", opacity: 0.7 }} />
                  <span className="eyebrow" style={{ margin: 0 }}>Tickets abiertos</span>
                </div>
                <strong style={{ fontSize: "2rem", color: ticketsError ? "var(--muted)" : openTickets.length === 0 ? "var(--success)" : openTickets.length <= 3 ? "var(--warning)" : "var(--danger)" }}>
                  {ticketsError ? "—" : openTickets.length}
                </strong>
                <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>
                  {ticketsError ? "Sin datos" : openTickets.length === 0 ? "Sin incidencias abiertas" : `${openTickets.filter((t) => t.priority === "critical" || t.priority === "high").length} de alta prioridad`}
                </span>
              </article>}

              {visible.integrations && (
              <article className="metric-card panel">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Shield size={16} style={{ color: "var(--security)", opacity: 0.7 }} />
                  <span className="eyebrow" style={{ margin: 0 }}>Consolas conectadas</span>
                </div>
                <strong style={{ fontSize: "2rem", color: activeIntegrations > 0 ? "var(--success)" : "var(--muted)" }}>
                  {integrationsError ? "—" : activeIntegrations}
                </strong>
                <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>
                  {integrationsError ? "No se pudo cargar" : `${integrations.length} en total, datos simulados`}
                </span>
              </article>
              )}

              {visible.services && <article className="metric-card panel">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <TrendingUp size={16} style={{ color: "var(--success)", opacity: 0.7 }} />
                  <span className="eyebrow" style={{ margin: 0 }}>Servicios contratados</span>
                </div>
                <strong style={{ fontSize: "2rem", color: clientServicesError ? "var(--muted)" : expiredServices > 0 ? "var(--danger)" : "var(--success)" }}>
                  {clientServicesError ? "—" : activeClientServices.length}
                </strong>
                <span style={{ color: expiredServices > 0 ? "var(--danger)" : "var(--muted)", fontSize: "0.8rem", fontWeight: expiredServices > 0 ? 600 : 400 }}>
                  {clientServicesError ? "Sin datos" : expiredServices > 0 ? `${expiredServices} vencido${expiredServices > 1 ? "s" : ""}` : `${activeClientServices.length - expiredServices} activo${activeClientServices.length - expiredServices !== 1 ? "s" : ""}`}
                </span>
              </article>}
            </div>

            {openTickets.length > 0 && (
              <article className="panel">
                <div className="panel-head">
                  <div><p className="eyebrow">Soporte</p><h3>Tickets abiertos recientes</h3></div>
                  <button className="button button-ghost" type="button" onClick={() => setActiveTab("tickets")}>Ver todos</button>
                </div>
                <div className="table-like">
                  <div className="table-row table-head !grid-cols-[70px_minmax(0,1fr)_120px_130px] max-[760px]:!hidden">
                    <span>ID</span><span>Título</span><span>Prioridad</span><span>Estado</span>
                  </div>
                  {openTickets.slice(0, 5).map((ticket) => (
                    <div className="table-row items-center !grid-cols-[70px_minmax(0,1fr)_120px_130px] max-[760px]:!grid-cols-[minmax(0,1fr)]" key={ticket.id}>
                      <span>#{ticket.id}</span>
                      <span style={{ fontSize: "0.85rem" }}>{ticket.title}</span>
                      <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
                      <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
                    </div>
                  ))}
                </div>
              </article>
            )}
          </>
        );
      })() : null}

      {activeTab === "info" ? (
        <article className="panel">
          <div className="card-meta">
            <div><span className="card-label">Empresa</span><span>{client.company_name}</span></div>
            <div><span className="card-label">Estado</span><span>{formatClientStatus(client.commercial_status)}</span></div>
            <div><span className="card-label">Razón social</span><span>{client.legal_name || "-"}</span></div>
            <div><span className="card-label">RUC</span><span>{client.tax_id || "-"}</span></div>
            <div><span className="card-label">Sector</span><span>{client.sector || "-"}</span></div>
            <div><span className="card-label">Tamaño</span><span>{client.size || "-"}</span></div>
            <div><span className="card-label">Notas</span><span>{client.notes || "-"}</span></div>
          </div>
        </article>
      ) : null}

      {activeTab === "sites" ? (
        <article className="panel">
          <div className="panel-head"><h3>Sedes</h3>{puedeEditar ? <div className="panel-actions"><button className="button button-primary" type="button" onClick={addSite} disabled={sitesError}>Nueva sede</button></div> : null}</div>
          <div className="table-like">
            <div className="table-row table-head table-row-wide"><span>Nombre</span><span>Dirección</span><span>Ciudad</span><span>{puedeEditar ? "Acciones" : ""}</span></div>
            {sitesError ? <p className="form-error" role="alert">No se pudieron cargar las sedes.</p> : activeSites.length === 0 ? <div className="empty-state">Sin sedes registradas.</div> : null}
            {activeSites.map((site) => (
              <div className="table-row table-row-wide" key={site.id}>
                <input readOnly={!puedeEditar} aria-label="Nombre" placeholder="Nombre" value={site.name} onChange={(e) => setSites((current) => current.map((item) => item.id === site.id ? { ...item, name: e.target.value } : item))} />
                <input readOnly={!puedeEditar} aria-label="Dirección" placeholder="Dirección" value={site.address || ""} onChange={(e) => setSites((current) => current.map((item) => item.id === site.id ? { ...item, address: e.target.value } : item))} />
                <input readOnly={!puedeEditar} aria-label="Ciudad" placeholder="Ciudad" value={site.city || ""} onChange={(e) => setSites((current) => current.map((item) => item.id === site.id ? { ...item, city: e.target.value } : item))} />
                {puedeEditar ? <div className="panel-actions"><button className="button button-secondary" type="button" onClick={() => saveSite(site)}>Guardar</button><button className="button button-ghost" type="button" onClick={() => removeSite(site.id)}>Eliminar</button></div> : <span />}
              </div>
            ))}
          </div>
        </article>
      ) : null}

      {activeTab === "contacts" ? (
        <article className="panel">
          <div className="panel-head"><h3>Contactos</h3>{puedeEditar ? <div className="panel-actions"><button className="button button-primary" type="button" onClick={addContact} disabled={contactsError}>Nuevo contacto</button></div> : null}</div>
          <div className="table-like">
            <div className="table-row table-head table-row-wide"><span>Nombre</span><span>Correo</span><span>Teléfono</span><span>{puedeEditar ? "Acciones" : ""}</span></div>
            {contactsError ? <p className="form-error" role="alert">No se pudieron cargar los contactos.</p> : activeContacts.length === 0 ? <div className="empty-state">Sin contactos registrados.</div> : null}
            {activeContacts.map((contact) => (
              <div className="table-row table-row-wide" key={contact.id}>
                <input readOnly={!puedeEditar} aria-label="Nombre" placeholder="Nombre" value={contact.name} onChange={(e) => setContacts((current) => current.map((item) => item.id === contact.id ? { ...item, name: e.target.value } : item))} />
                <input readOnly={!puedeEditar} aria-label="Correo" placeholder="Correo" value={contact.email || ""} onChange={(e) => setContacts((current) => current.map((item) => item.id === contact.id ? { ...item, email: e.target.value } : item))} />
                <input readOnly={!puedeEditar} aria-label="Teléfono" placeholder="Teléfono" value={contact.phone || ""} onChange={(e) => setContacts((current) => current.map((item) => item.id === contact.id ? { ...item, phone: e.target.value } : item))} />
                {puedeEditar ? <div className="panel-actions"><button className="button button-secondary" type="button" onClick={() => saveContact(contact)}>Guardar</button><button className="button button-ghost" type="button" onClick={() => removeContact(contact.id)}>Eliminar</button></div> : <span />}
              </div>
            ))}
          </div>
        </article>
      ) : null}

      {activeTab === "services" ? (
        <article className="panel">
          <div className="panel-head"><h3>Servicios contratados</h3></div>
          <div className="panel-actions">
            {clientServicesError || !puedeEditar ? null : services.filter((service) => !activeClientServices.some((item) => item.service_id === service.id)).map((service) => (
              <button key={service.id} className="button button-ghost !whitespace-normal max-w-full [overflow-wrap:anywhere]" type="button" onClick={() => addClientService(service.id)}>Agregar {service.title}</button>
            ))}
          </div>
          <div className="table-like">
            <div className="table-row table-head table-row-wide"><span>Servicio</span><span>Inicio</span><span>Fin</span><span>{puedeEditar ? "Acciones" : ""}</span></div>
            {clientServicesError || servicesError ? <p className="form-error" role="alert">No se pudieron cargar los servicios.</p> : activeClientServices.length === 0 ? <div className="empty-state">Sin servicios contratados.</div> : null}
            {activeClientServices.map((item) => (
              <div className="table-row table-row-wide" key={item.id}>
                <span>{serviceName(item.service_id)}</span>
                <input type="date" readOnly={!puedeEditar} aria-label="Inicio" value={item.starts_at || ""} onChange={(e) => setClientServices((current) => current.map((entry) => entry.id === item.id ? { ...entry, starts_at: e.target.value || null } : entry))} />
                <input type="date" readOnly={!puedeEditar} aria-label="Fin" value={item.ends_at || ""} onChange={(e) => setClientServices((current) => current.map((entry) => entry.id === item.id ? { ...entry, ends_at: e.target.value || null } : entry))} />
                {puedeEditar ? <div className="panel-actions"><button className="button button-secondary" type="button" onClick={() => saveClientService(item)}>Guardar</button><button className="button button-ghost" type="button" onClick={() => removeClientService(item.id)}>Eliminar</button></div> : <span />}
              </div>
            ))}
          </div>
        </article>
      ) : null}

      {activeTab === "quotes" ? <CotizacionesCliente clientId={clientId} cotizaciones={cotizaciones} /> : null}

      {activeTab === "payments" ? <PagosDelCliente pagos={pagos} /> : null}

      {activeTab === "access" && puedeEditar ? <AccesoCliente clientId={clientId} /> : null}

      {TELEMETRIA && activeTab === "integrations" ? (
        <article className="panel page-stack">
          <AvisoSimulado>Los conectores todavía no contactan las consolas.</AvisoSimulado>
          {integrationsError ? <p className="state-error" role="alert">No se pudieron cargar las consolas.</p> : null}
          {!integrationsError && integrations.length === 0 ? <div className="empty-state">Este cliente no tiene consolas.</div> : null}
          <div className="card-grid">
            {integrations.map((item) => (
              <article className="card" key={item.id}>
                <div className="card-header">
                  <div className="card-title">
                    <strong>{item.name}</strong>
                    <span className="card-subtitle">{item.connector_type}</span>
                  </div>
                  <div className="card-badges">
                    <span className={`badge ${estadoConsola(item).badge}`}>{estadoConsola(item).label}</span>
                  </div>
                </div>
                <div className="card-meta">
                  {item.license_expires_at && (
                    <div>
                      <span className="card-label">Vence licencia</span>
                      <span style={{ color: item.is_license_expired ? "var(--danger)" : "var(--text)", fontWeight: item.is_license_expired ? 600 : 400 }}>
                        {fechaCorta(item.license_expires_at)}
                      </span>
                    </div>
                  )}
                  {item.license_type && (
                    <div><span className="card-label">Tipo</span><span>{item.license_type}</span></div>
                  )}
                </div>
                <div className="card-actions">
                  <Link className="button button-secondary" href={`/dashboard/integrations/${item.id}`}>Ver consola</Link>
                </div>
              </article>
            ))}
          </div>
        </article>
      ) : null}

      {activeTab === "inventory" ? (() => {
        const deviceTypes = [...new Set(devices.map((d) => d.device_type).filter(Boolean))] as string[];
        const filteredDevices = deviceTypeFilter
          ? devices.filter((d) => d.device_type === deviceTypeFilter)
          : devices;
        return (
          <article className="panel">
            <div className="panel-head">
              <div><p className="eyebrow">Activos</p><h3>Inventario</h3></div>
              <div className="panel-actions">
                <select aria-label="Tipo de equipo" value={deviceTypeFilter} onChange={(e) => setDeviceTypeFilter(e.target.value)}>
                  <option value="">Todos los tipos</option>
                  {deviceTypes.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>
            <div className="table-like">
              <div className="table-row table-head table-row-wide"><span>Hostname</span><span>Tipo</span><span>IP</span><span>Estado</span></div>
              {filteredDevices.map((device) => (
                <div className="table-row table-row-wide" key={device.id}>
                  <span>{device.hostname}</span>
                  <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>{device.device_type || "—"}</span>
                  <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>{device.ip_address || "—"}</span>
                  <span><span className={`badge ${getStatusBadgeClass(device.status)}`}>{getDeviceStatusLabel(device.status)}</span></span>
                </div>
              ))}
              {devicesError ? <p className="form-error" role="alert">No se pudo cargar el inventario.</p> : filteredDevices.length === 0 && <div className="empty-state">Sin activos{deviceTypeFilter ? ` de tipo "${deviceTypeFilter}"` : ""}.</div>}
            </div>
          </article>
        );
      })() : null}

      {activeTab === "sistemas" ? <SistemasLista clientId={clientId} readOnly={!puedeEditar || !canWrite("systems") || !visible.projects} /> : null}

      {activeTab === "projects" ? <ClientProjects key={client.id} client={client} isAdmin={puedeEditar && canWrite("projects") && canRead("services")} /> : null}

      {activeTab === "tickets" ? (() => {
        const filteredTickets = tickets.filter((t) => {
          if (ticketStatusFilter && t.status !== ticketStatusFilter) return false;
          if (ticketPriorityFilter && t.priority !== ticketPriorityFilter) return false;
          return true;
        });
        const openCount = tickets.filter((t) => t.status === "open" || t.status === "in_progress" || t.status === "pending").length;
        return (
          <article className="panel">
            <div className="panel-head">
              <div><p className="eyebrow">Soporte</p><h3>Tickets{ticketsError ? "" : ` (${openCount} abiertos)`}</h3></div>
              <div className="panel-actions">
                <select aria-label="Estado" value={ticketStatusFilter} onChange={(e) => setTicketStatusFilter(e.target.value)}>
                  <option value="">Todos los estados</option>
                  {["open","in_progress","pending","resolved","closed"].map((s) => <option key={s} value={s}>{getTicketStatusLabel(s)}</option>)}
                </select>
                <select aria-label="Prioridad" value={ticketPriorityFilter} onChange={(e) => setTicketPriorityFilter(e.target.value)}>
                  <option value="">Todas las prioridades</option>
                  {["critical","high","medium","low"].map((p) => <option key={p} value={p}>{getSeverityLabel(p)}</option>)}
                </select>
              </div>
            </div>
            <div className="table-like">
              <div className="table-row table-head table-row-wide"><span>ID</span><span>Título</span><span>Prioridad</span><span>Estado</span></div>
              {filteredTickets.map((ticket) => (
                <div className="table-row table-row-wide" key={ticket.id}>
                  <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>#{ticket.id}</span>
                  <span style={{ fontSize: "0.85rem" }}>{ticket.title}</span>
                  <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
                  <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
                </div>
              ))}
              {ticketsError ? <p className="form-error" role="alert">No se pudieron cargar los tickets.</p> : filteredTickets.length === 0 && <div className="empty-state">Sin tickets con los filtros seleccionados.</div>}
            </div>
          </article>
        );
      })() : null}

      {activeTab === "reviews" ? (() => {
        const closedCount = reviews.filter((r) => r.status === "closed").length;
        return (
          <article className="panel">
            <div className="panel-head">
              <div><p className="eyebrow">Seguridad</p><h3>Revisiones de seguridad{reviewsError ? "" : ` (${closedCount} cerradas)`}</h3></div>
              <Link className="button button-ghost" href={`/dashboard/security-reviews?client_id=${clientId}`}>
                Ver en módulo
              </Link>
            </div>
            <div className="table-like">
              <div className="table-row table-head !grid-cols-[60px_minmax(0,1fr)_minmax(0,1fr)_120px_minmax(0,1.2fr)_110px] max-[1100px]:!hidden">
                <span>ID</span><span>Programada</span><span>Ejecutada</span><span>Estado</span><span>Hallazgos</span><span></span>
              </div>
              {reviewsError ? (
                <p className="form-error" role="alert">No se pudieron cargar las revisiones.</p>
              ) : reviews.length === 0 ? (
                <div className="empty-state">Sin revisiones de seguridad para este cliente.</div>
              ) : reviews.map((review) => {
                const totalFindings = review.findings_count ?? 0;
                const critical = review.critical_findings_count ?? 0;
                return (
                  <div className="table-row items-center !grid-cols-[60px_minmax(0,1fr)_minmax(0,1fr)_120px_minmax(0,1.2fr)_110px] max-[1100px]:!grid-cols-[minmax(0,1fr)]" key={review.id}>
                    <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>#{review.id}</span>
                    <span style={{ fontSize: "0.82rem" }}>
                      {review.scheduled_at ? new Date(review.scheduled_at).toLocaleDateString("es-PE") : "—"}
                    </span>
                    <span style={{ fontSize: "0.82rem" }}>
                      {review.executed_at ? new Date(review.executed_at).toLocaleDateString("es-PE") : "—"}
                    </span>
                    <span><span className={`badge ${getStatusBadgeClass(review.status)}`}>{getReviewStatusLabel(review.status)}</span></span>
                    <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {totalFindings === 0 ? (
                        <span style={{ color: "var(--success)", fontSize: "0.78rem", fontWeight: 600 }}>✓ Sin hallazgos</span>
                      ) : (
                        <>
                          <span className="badge" title={`${totalFindings} hallazgos totales`} style={{ background: "rgba(59,130,246,0.15)", color: "var(--text)", border: "1px solid rgba(59,130,246,0.3)" }}>
                            {totalFindings}
                          </span>
                          {critical > 0 && (
                            <span className="badge" title={`${critical} crítico${critical > 1 ? "s" : ""}`} style={{ background: "rgba(239,68,68,0.18)", color: "var(--danger)", border: "1px solid rgba(239,68,68,0.35)" }}>
                              {critical} crítico{critical > 1 ? "s" : ""}
                            </span>
                          )}
                        </>
                      )}
                    </span>
                    <span>
                      <Link className="button button-ghost button-sm" href={`/dashboard/security-reviews/${review.id}`}>
                        Detalle
                      </Link>
                    </span>
                  </div>
                );
              })}
            </div>
          </article>
        );
      })() : null}
    </section>
  );
}
