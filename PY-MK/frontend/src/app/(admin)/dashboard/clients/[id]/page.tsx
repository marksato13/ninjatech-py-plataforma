"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FileBarChart2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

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
import { CotizacionesCliente, PagosDelCliente, TarjetasComerciales } from "./panel-comercial";
import { Resumen } from "./resumen";
import { ConsolasCliente, InventarioCliente, RevisionesCliente, TicketsCliente } from "./soporte";
import { FormularioAlta, type CampoAlta } from "./formulario-alta";
import { TablaEditable } from "./tabla-editable";
import { useEditableRows } from "./use-editable-rows";
import { capsulaActiva } from "@/lib/capsulas";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { formatClientStatus, getStatusBadgeClass } from "@/lib/role-utils";
import { QK } from "@/lib/query-keys";
import { AccesoCliente } from "@/components/dashboard/acceso-cliente";
import { ClientProjects } from "@/components/dashboard/client-projects";
import { SistemasLista } from "@/components/ninja-dev/sistemas-lista";

// Las consolas (integrations) y la puntuacion por host son de la capsula de
// telemetria. Apagada, sus rutas no existen en el backend: no se consultan ni se
// muestra lo que depende de ellas.
const TELEMETRIA = capsulaActiva("telemetria");

type TabKey = "resumen" | "info" | "sites" | "contacts" | "services" | "quotes" | "payments" | "access" | "integrations" | "inventory" | "sistemas" | "projects" | "tickets" | "reviews";

/** D-27: lo que pide el alta. Los límites son los de las columnas del servidor. */
const CAMPOS_SEDE: CampoAlta[] = [
  { name: "name", label: "Nombre", maxLength: 160, required: true },
  { name: "address", label: "Dirección", maxLength: 255 },
  { name: "city", label: "Ciudad", maxLength: 100 },
  { name: "country", label: "País", maxLength: 100 },
];
const CAMPOS_CONTACTO: CampoAlta[] = [
  { name: "name", label: "Nombre", maxLength: 160, required: true },
  { name: "role", label: "Cargo", maxLength: 100 },
  { name: "email", label: "Correo", maxLength: 160, type: "email" },
  { name: "phone", label: "Teléfono", maxLength: 50, type: "tel" },
  { name: "is_primary", label: "Contacto principal", type: "checkbox", hint: "Si ya había otro, deja de serlo." },
];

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
  const [ticketFilter, setTicketFilter] = useState({ status: "", priority: "" });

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

  const queryClient = useQueryClient();
  // Aquí y no en cada tabla: lo escrito sin guardar se conserva al cambiar de pestaña.
  const siteRows = useEditableRows(QK.clientSites(clientId), sites);
  // El contacto principal, primero: así se ve de un vistazo quién es.
  const contactRows = useEditableRows(QK.clientContacts(clientId),
    [...contacts].sort((a, b) => Number(b.is_primary) - Number(a.is_primary)));
  const [alta, setAlta] = useState<"sede" | "contacto" | null>(null);
  const serviceRows = useEditableRows(QK.clientServices(clientId), clientServices);

  const loading = clientLoading;
  const error = clientError ? (clientError instanceof Error ? clientError.message : "No se pudo cargar el cliente") : "";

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
            className="button button-secondary !gap-1.5"
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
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

      {activeTab === "resumen" ? (
        <Resumen onVerTickets={() => setActiveTab("tickets")}
          equipos={visible.inventory ? { items: devices, failed: devicesError } : undefined}
          tickets={visible.tickets ? { items: tickets, failed: ticketsError } : undefined}
          consolas={visible.integrations ? { items: integrations, failed: integrationsError } : undefined}
          servicios={visible.services ? { items: clientServices, failed: clientServicesError } : undefined}>
          <TarjetasComerciales onAbrir={setActiveTab}
            pagos={visible.payments ? pagos : undefined}
            cotizaciones={visible.quotes ? cotizaciones : undefined}
            proyectos={visible.projects ? proyectos : undefined} />
          {!visible.inventory && !visible.tickets && !visible.services && !visible.integrations && !visible.projects && !visible.quotes &&
            <p className="muted-small">Consulta la información del cliente, sus sedes y contactos en las pestañas.</p>}
        </Resumen>
      ) : null}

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
        <TablaEditable rows={siteRows} canEdit={puedeEditar} failed={sitesError} addLabel="Nueva sede" addDisabled={sitesError}
          columns={[
            { label: "Nombre", field: "name", maxLength: 160 }, { label: "Dirección", field: "address", maxLength: 255 },
            { label: "Ciudad", field: "city", maxLength: 100 }, { label: "País", field: "country", maxLength: 100 },
          ]}
          rowName={(site) => site.name}
          texts={{
            title: "Sedes", empty: "Sin sedes registradas.", failed: "No se pudieron cargar las sedes.",
            saved: "Sede actualizada", saveFailed: "No se pudo actualizar", addFailed: "No se pudo crear sede",
            confirm: "¿Eliminar esta sede?", confirmText: "Se eliminará de la ficha del cliente.",
          }}
          onAdd={() => setAlta("sede")}
          save={(site) => updateClientSite(site.id, site)} remove={deleteClientSite}
          onChanged={() => void queryClient.invalidateQueries({ queryKey: QK.allClientSites() })} />
      ) : null}

      {activeTab === "contacts" ? (
        <TablaEditable rows={contactRows} canEdit={puedeEditar} failed={contactsError} addLabel="Nuevo contacto" addDisabled={contactsError}
          columns={[
            { label: "Nombre", field: "name", maxLength: 160 }, { label: "Cargo", field: "role", maxLength: 100 },
            { label: "Correo", field: "email", maxLength: 160 }, { label: "Teléfono", field: "phone", maxLength: 50 },
            { label: "Contacto principal", field: "is_primary", type: "checkbox",
              render: (contact) => contact.is_primary ? <span className="badge badge-approved">Principal</span> : null },
          ]}
          rowName={(contact) => contact.name}
          texts={{
            title: "Contactos", empty: "Sin contactos registrados.", failed: "No se pudieron cargar los contactos.",
            saved: "Contacto actualizado", saveFailed: "No se pudo actualizar", addFailed: "No se pudo crear contacto",
            confirm: "¿Eliminar este contacto?", confirmText: "Se eliminará de la ficha del cliente.",
          }}
          onAdd={() => setAlta("contacto")}
          save={(contact) => updateClientContact(contact.id, contact)} remove={deleteClientContact}
          // Marcar un principal desmarca a los demás en el servidor: se vuelve a leer la lista.
          onChanged={() => void queryClient.invalidateQueries({ queryKey: QK.clientContacts(clientId) })} />
      ) : null}

      <FormularioAlta abierto={alta === "sede"} titulo="Nueva sede" confirmar="Guardar sede" exito="Sede creada"
        onCerrar={() => setAlta(null)} campos={CAMPOS_SEDE}
        crear={async (v) => {
          await siteRows.added(await createClientSite({ ...v, client_id: clientId, status: "active" } as Omit<ClientSiteItem, "id">));
          void queryClient.invalidateQueries({ queryKey: QK.allClientSites() });
        }} />
      <FormularioAlta abierto={alta === "contacto"} titulo="Nuevo contacto" confirmar="Guardar contacto" exito="Contacto creado"
        onCerrar={() => setAlta(null)} campos={CAMPOS_CONTACTO}
        crear={async (v) => {
          await contactRows.added(await createClientContact({ ...v, client_id: clientId } as Omit<ClientContactItem, "id">));
          void queryClient.invalidateQueries({ queryKey: QK.clientContacts(clientId) });
        }} />

      {activeTab === "services" ? (
        <TablaEditable rows={serviceRows} canEdit={puedeEditar} failed={clientServicesError || servicesError}
          columns={[
            { label: "Servicio", render: (item) => services.find((s) => s.id === item.service_id)?.title || `Servicio ${item.service_id}` },
            { label: "Inicio", field: "starts_at", type: "date" }, { label: "Fin", field: "ends_at", type: "date" },
          ]}
          texts={{
            title: "Servicios contratados", empty: "Sin servicios contratados.", failed: "No se pudieron cargar los servicios.",
            saved: "Servicio actualizado", saveFailed: "No se pudo actualizar servicio", addFailed: "No se pudo vincular servicio",
            confirm: "¿Eliminar este servicio del cliente?", confirmText: "Dejará de figurar como contratado.",
          }}
          options={clientServicesError ? [] : services.filter((s) => !clientServices.some((item) => item.service_id === s.id)).map((s) => ({ id: s.id, label: `Agregar ${s.title}` }))}
          create={(serviceId) => createClientService({ client_id: clientId, service_id: serviceId!, starts_at: null, ends_at: null })}
          save={(item) => updateClientService(item.id, { starts_at: item.starts_at, ends_at: item.ends_at })} remove={deleteClientService} />
      ) : null}

      {activeTab === "quotes" ? <CotizacionesCliente clientId={clientId} cotizaciones={cotizaciones} /> : null}

      {activeTab === "payments" ? <PagosDelCliente pagos={pagos} /> : null}

      {activeTab === "access" && puedeEditar ? <AccesoCliente clientId={clientId} /> : null}

      {TELEMETRIA && activeTab === "integrations" ? <ConsolasCliente items={integrations} failed={integrationsError} /> : null}

      {activeTab === "inventory" ? <InventarioCliente items={devices} failed={devicesError} tipo={deviceTypeFilter} onTipo={setDeviceTypeFilter} /> : null}

      {activeTab === "sistemas" ? <SistemasLista clientId={clientId} readOnly={!puedeEditar || !canWrite("systems") || !visible.projects} /> : null}

      {activeTab === "projects" ? <ClientProjects key={client.id} client={client} isAdmin={puedeEditar && canWrite("projects") && canRead("services")} /> : null}

      {activeTab === "tickets" ? <TicketsCliente items={tickets} failed={ticketsError} filtro={ticketFilter} onFiltro={setTicketFilter} /> : null}

      {activeTab === "reviews" ? <RevisionesCliente clientId={clientId} items={reviews} failed={reviewsError} /> : null}
    </section>
  );
}
