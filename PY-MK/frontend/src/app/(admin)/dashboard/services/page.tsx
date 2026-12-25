"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCommercialAccess } from "@/components/commercial/access";
import { DateLabel } from "@/components/ui/date-label";
import { lineInMode, listMode } from "@/lib/dashboard-filters";
import { Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HomepageManager } from "@/components/dashboard/homepage-manager";
import { ServiceEditor } from "@/components/dashboard/service-editor";
import { ServiceCard } from "@/components/ui/service-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FolderPlus, Inbox, Layers, Pencil, Plus } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

import {
  assignServiceArea,
  createService,
  convertServiceRequest,
  DashboardClient,
  deleteService,
  getAreas,
  getClients,
  getMisLineas,
  getMisMenus,
  getOpenRevisions,
  getProjectTypes,
  getServiceRequests,
  getServices,
  ProjectTypeItem,
  ServiceItem,
  ServiceRequestItem,
  updateServiceRequestStatus,
} from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { ApiError } from "@/lib/session-expired";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { ChipLinea } from "@/components/dashboard/chip-linea";
import { lineaDeArea, mapaDeAreas } from "@/lib/lineas";
import { NOMBRE_MODO, useModo, visibleEnModo } from "@/lib/modo";

const emptyService = { title: "", areaId: "", category: "", summary: "", description: "", price_label: "", is_public: true, active: true };

function areaError(err: unknown) {
  if (err instanceof ApiError && [403, 404, 409].includes(err.status)) return err.message;
  return "Comprueba que el área esté activa y vuelve a intentarlo.";
}

const statuses = [
  { id: "all", label: "Todas" },
  { id: "NEW", label: "Nuevas" },
  { id: "REVIEW", label: "En revisión" },
  { id: "CLOSED", label: "Cerradas" },
];

export default function DashboardServicesPage() {
  return <Suspense fallback={<Skeleton label="Cargando servicios" />}><ServiceWorkspace /></Suspense>;
}

function ServiceWorkspace() {
  const { canWrite, canRead, viewer } = useCommercialAccess();
  const canManage = canWrite("services");
  const isSuperAdmin = canManage && viewer.role === "super_admin";
  const canConvert = canManage && canWrite("projects") && canRead("clients");
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const router = useRouter();
  const preferred = useModo();
  const mode = listMode(preferred, params.get("line"));
  const serviceId = params.get("service") ?? "";
  const requestId = params.get("request") ?? "";
  const status = statuses.find((s) => s.id === params.get("status"))?.id ?? "all";
  const inbox = params.has("status") || !!requestId || !!serviceId;
  const [query, setQuery] = useState("");
  const [publication, setPublication] = useState("active");
  const [updating, setUpdating] = useState(false);

  function navigate(state: string, service = "", keepLine = true) {
    const target = new URLSearchParams();
    if (state) target.set("status", state);
    if (service) target.set("service", service);
    if (keepLine && mode !== preferred) target.set("line", mode);
    if (inbox !== Boolean(state) || requestId) setQuery("");
    router.push(target.size ? `/dashboard/services?${target}` : "/dashboard/services", { scroll: false });
  }

  const [createOpen, setCreateOpen]   = useState(false);
  const [createForm, setCreateForm] = useState(emptyService);
  const [assignment, setAssignment] = useState<{ serviceId: number; areaId: string } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [createSaving, setCreateSaving] = useState(false);
  const [convertReq, setConvertReq] = useState<ServiceRequestItem | null>(null);
  const [convertForm, setConvertForm] = useState({ project_type_id: "", client_id: "", name: "" });
  const [converting, setConverting] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const catalog = useQuery({ queryKey: QK.services(), queryFn: getServices });
  const pending = useQuery({ queryKey: QK.openRevisions(), queryFn: getOpenRevisions, enabled: canManage && !inbox });
  const areas = useQuery({ queryKey: QK.areas(), queryFn: getAreas, enabled: !inbox || (canManage && !!assignment) });
  const menus = useQuery({
    queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000,
    enabled: canManage && (createOpen || !!assignment),
  });
  const lines = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, enabled: mode !== "todo" });
  const queue = useQuery({ queryKey: QK.serviceRequests(), queryFn: getServiceRequests });
  const types = useQuery<ProjectTypeItem[]>({
    queryKey: QK.projectTypes(), queryFn: getProjectTypes, enabled: canConvert && !!convertReq,
  });
  const clients = useQuery<DashboardClient[]>({
    queryKey: QK.clients(), queryFn: getClients, enabled: canConvert && !!convertReq && !convertReq.client_id,
  });

  const services = catalog.data ?? [];
  const areaMap = mapaDeAreas(areas.data);
  const serviceMap = new Map(services.map((s) => [s.id, s]));
  const serviceName = (id: number) => serviceMap.get(id)?.title ?? `Servicio #${id}`;
  const inScope = lineInMode(lines.data, mode);
  const requests = (queue.data ?? []).filter((r) => inScope(r.line_id))
    .sort((a, b) => b.id - a.id);
  const countByService = new Map<number, number>();
  for (const req of requests) countByService.set(req.service_id, (countByService.get(req.service_id) ?? 0) + 1);

  const pendingStatus = new Map(canManage ? pending.data?.map((r) => [r.service_id, r.status]) : []);
  const toApprove = services.filter((s) => pendingStatus.get(s.id) === "submitted").length;
  const editing = canManage && editingId !== null ? serviceMap.get(editingId) : undefined;

  const search = query.trim().toLocaleLowerCase("es");
  const matches = (...fields: (string | null | undefined)[]) => !search || fields.some((v) => v?.toLocaleLowerCase("es").includes(search));
  const listed = services.filter((s) => visibleEnModo(lineaDeArea(s.area_id, areaMap), mode)
    && (publication === "all" || (publication === "pending" ? pendingStatus.has(s.id) : publication === "active" ? s.active : !s.active))
    && matches(s.title, s.category, s.summary));
  const selected = requests.filter((r) => (!serviceId || String(r.service_id) === serviceId)
    && (!requestId || String(r.id) === requestId) && matches(`#${r.id}`, r.requester_name, r.requester_email, serviceName(r.service_id)));
  const filtered = selected.filter((r) => status === "all" || r.status === status);
  const scoped = mode !== "todo";
  const lineError = scoped && lines.isError;
  const ready = queue.isSuccess && (!scoped || lines.isSuccess);

  const activeAreas = areas.isSuccess && menus.isSuccess && menus.data.role === viewer.role ? areas.data.filter((a) =>
    a.is_active && (!a.business_line || menus.data.families.includes(a.business_line))) : [];
  const available = (id: string) => activeAreas.some((area) => area.id === Number(id));

  function areaSelector(value: string, onChange: (id: string) => void, optional = false) {
    if (areas.isError || menus.isError) return (
      <div role="alert">
        No se pudieron cargar las áreas. <Button variant="link" onClick={() => { void areas.refetch(); void menus.refetch(); }}>Reintentar</Button>
      </div>
    );
    if (areas.isPending || menus.isPending) return <Skeleton label="Cargando áreas" />;
    if (!activeAreas.length) return <p role="status">No hay áreas activas disponibles para tu perfil. Para convertir solicitudes se necesita una.</p>;
    return (
      <label className="form-field">Área del servicio {optional ? "(opcional)" : "*"}
        <select required={!optional} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{optional ? "Asignar después" : "Selecciona un área"}</option>
          {activeAreas.map((area) => <option key={area.id} value={area.id}>
            {area.name}{area.business_line && ` · ${NOMBRE_MODO[area.business_line]}`}
          </option>)}
        </select>
        {optional && !value && <span className="muted-small">Puedes asignarla antes de convertir una solicitud en proyecto.</span>}
      </label>
    );
  }

  function assignButton(id: number) {
    if (!canManage || !serviceMap.has(id) || serviceMap.get(id)?.area_id) return null;
    return (
      <Button variant="secondary" className="button-sm" aria-label={`Asignar área a ${serviceName(id)}`}
        onClick={() => setAssignment({ serviceId: id, areaId: "" })}>Asignar área</Button>
    );
  }

  async function handleAssignArea() {
    if (!canManage || assigning || !assignment || !available(assignment.areaId)) return;
    setAssigning(true);
    try {
      const saved = await assignServiceArea(assignment.serviceId, Number(assignment.areaId));
      queryClient.setQueryData<ServiceItem[]>(QK.services(), (rows) =>
        rows?.map((service) => service.id === saved.id ? saved : service));
      void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      void queryClient.invalidateQueries({ queryKey: QK.services() });
      setAssignment(null);
      notifySuccess("Área asignada", `${saved.title} quedó en ${areaMap.get(saved.area_id ?? 0)?.name ?? "el área elegida"}.`);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        void queryClient.invalidateQueries({ queryKey: QK.services() });
        void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      }
      void areas.refetch();
      notifyError("No se pudo asignar el área", areaError(err));
    } finally {
      setAssigning(false);
    }
  }

  async function handleCreateService() {
    if (!canManage || createSaving || createForm.title.trim().length < 2 ||
      (createForm.areaId && !available(createForm.areaId))) return;
    const slug = createForm.title.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (slug.length < 2) return notifyError("El nombre debe incluir al menos dos letras o números.");
    setCreateSaving(true);
    try {
      const created = await createService({
        title:       createForm.title.trim(),
        slug,
        area_id: createForm.areaId ? Number(createForm.areaId) : null,
        category:    createForm.category || null,
        summary:     createForm.summary || null,
        description: createForm.description || null,
        price_label: createForm.price_label || null,
        is_public:   createForm.is_public,
        active:      createForm.active,
      });
      queryClient.setQueryData<ServiceItem[]>(QK.services(), (prev = []) => [...prev, created]);
      setPublication(created.active ? "active" : "inactive");
      setQuery("");
      notifySuccess("Servicio creado", createForm.is_public && !created.is_public ? "Queda interno hasta que un super admin lo publique." : undefined);
      void queryClient.invalidateQueries({ queryKey: QK.openRevisions() });
      void queryClient.invalidateQueries({ queryKey: QK.managedHighlights() });
      setCreateOpen(false);
      setCreateForm(emptyService);
    } catch (err) {
      if (createForm.areaId) void areas.refetch();
      notifyError("No se pudo crear el servicio", createForm.areaId ? areaError(err)
        : "Revisa el nombre del servicio y vuelve a intentarlo.");
    } finally {
      setCreateSaving(false);
    }
  }

  async function handleDeleteService(service: ServiceItem) {
    if (!isSuperAdmin) return;
    const confirmed = await confirmDelete({ title: `¿Eliminar "${service.title}"?`, text: "Se eliminará del catálogo." });
    if (!confirmed) return;
    try {
      await deleteService(service.id);
      queryClient.setQueryData<ServiceItem[]>(QK.services(), (prev = []) => prev.filter((s) => s.id !== service.id));
      notifySuccess("Servicio eliminado");
      void queryClient.invalidateQueries({ queryKey: QK.managedHighlights() });
      void queryClient.invalidateQueries({ queryKey: QK.highlights() });
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  async function handleStatusChange(req: ServiceRequestItem, newStatus: string) {
    if (!canManage || updating || req.project_id || req.status === "CLOSED") return;
    setUpdating(true);
    try {
      const updated = await updateServiceRequestStatus(req.id, newStatus);
      queryClient.setQueryData<ServiceRequestItem[]>(QK.serviceRequests(), (prev = []) =>
        prev.map((r) => r.id === req.id ? updated : r)
      );
      void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      notifySuccess("Estado actualizado");
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setUpdating(false);
    }
  }

  async function handleConvert() {
    if (!canConvert || converting || !convertReq || !convertForm.project_type_id) return;
    if (!convertReq.client_id && !convertForm.client_id) {
      notifyError("Falta el cliente", "La solicitud llegó del formulario público: elige a qué cliente pertenece.");
      return;
    }
    setConverting(true);
    try {
      const updated = await convertServiceRequest(convertReq.id, {
        project_type_id: Number(convertForm.project_type_id),
        client_id: convertReq.client_id ? null : Number(convertForm.client_id),
        name: convertForm.name.trim() || null,
      });
      queryClient.setQueryData<ServiceRequestItem[]>(QK.serviceRequests(), (prev = []) =>
        prev.map((r) => r.id === updated.id ? updated : r)
      );
      void queryClient.invalidateQueries({ queryKey: QK.projects() });
      void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      notifySuccess("Proyecto creado", `La solicitud quedó enlazada al proyecto #${updated.project_id}.`);
      setConvertReq(null);
      setConvertForm({ project_type_id: "", client_id: "", name: "" });
    } catch (err) {
      notifyError("No se pudo convertir", err instanceof Error ? err.message : undefined);
    } finally {
      setConverting(false);
    }
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <h2>Servicios</h2>
        {canManage && !inbox && <Button onClick={() => setCreateOpen(true)}><Plus size={18} aria-hidden="true" />Nuevo servicio</Button>}
      </div>

      <div className="tab-list items-center" role="group" aria-label="Vista de servicios">
        <button type="button" className={`tab ${!inbox ? "tab-active" : ""}`} aria-pressed={!inbox} onClick={() => navigate("")}>
          <Layers size={18} aria-hidden="true" />Catálogo
        </button>
        <button type="button" className={`tab ${inbox ? "tab-active" : ""}`} aria-pressed={inbox} onClick={() => navigate("all")}>
          <Inbox size={18} aria-hidden="true" />Solicitudes recibidas
          <span className="tabular-nums">{ready ? requests.length : "…"}</span>
        </button>
        {mode !== preferred && <Button variant="link" onClick={() => navigate(inbox ? "all" : "", "", false)}>
          Ver todas las líneas
        </Button>}
        {scoped && <span className="muted-small">Vista {NOMBRE_MODO[mode]}</span>}
      </div>

      {!inbox ? (
        <section aria-label="Catálogo de servicios" className="grid gap-4">
          <div className="filter-bar">
            <label className="form-field">Buscar servicio
              <input type="search" placeholder="Nombre, categoría o resumen" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label className="form-field">Disponibilidad
              <select value={publication} onChange={(e) => setPublication(e.target.value)}>
                <option value="active">Activos</option><option value="inactive">Inactivos</option>
                {canManage && <option value="pending">Con cambios sin publicar</option>}<option value="all">Todos</option>
              </select>
            </label>
          </div>
          {isSuperAdmin && toApprove > 0 && publication !== "pending" && (
            <p role="status">{toApprove === 1 ? "Hay 1 servicio por aprobar." : `Hay ${toApprove} servicios por aprobar.`}{" "}
              <Button variant="link" onClick={() => { setQuery(""); setPublication("pending"); }}>Revisar</Button></p>
          )}
          {canManage && pending.isError && <p role="alert">No se pudieron cargar los cambios sin publicar.{" "}
            <Button variant="link" onClick={() => void pending.refetch()}>Reintentar</Button></p>}
          {catalog.isError || (scoped && areas.isError) ? (
            <EmptyState icon={Layers} title="No se pudo cargar el catálogo"
              action={{ label: "Reintentar", onClick: () => { void catalog.refetch(); void areas.refetch(); } }} />
          ) : catalog.isPending || (scoped && areas.isPending) ? <Skeleton label="Cargando catálogo" /> : !listed.length ? (
            <EmptyState icon={Layers} title={services.length ? "Ningún servicio coincide con los filtros" : "Aún no hay servicios"}
              action={services.length ? { label: "Quitar filtros", onClick: () => { setQuery(""); setPublication("all"); } } : undefined} />
          ) : (
            <div className="card-grid">
              {listed.map((service) => (
                <ServiceCard key={service.id} service={service}
                  provider={<>
                    <ChipLinea linea={lineaDeArea(service.area_id, areaMap)} />
                    {service.area_id && areaMap.has(service.area_id) && <span className="badge">{areaMap.get(service.area_id)?.name}</span>}
                    {!service.active ? <span className="badge">Inactivo</span> : !service.is_public && <span className="badge">Solo interno</span>}
                    {pendingStatus.has(service.id) && (pendingStatus.get(service.id) === "submitted"
                      ? <span className="badge badge-pending">Por aprobar</span> : <span className="badge badge-draft">Borrador</span>)}
                  </>}
                  onDelete={isSuperAdmin ? () => void handleDeleteService(service) : undefined}>
                  {assignButton(service.id)}
                  {canManage && <Button variant="secondary" aria-label={`Editar ${service.title}`} onClick={() => setEditingId(service.id)}>
                    <Pencil size={18} aria-hidden="true" /> Editar
                  </Button>}
                  <Button variant="secondary" aria-label={`Ver solicitudes de ${service.title}`} onClick={() => navigate("all", String(service.id))}>
                    <Inbox size={18} aria-hidden="true" /> Ver solicitudes
                    <span className="badge">{ready ? countByService.get(service.id) ?? 0 : "—"}</span>
                  </Button>
                </ServiceCard>
              ))}
            </div>
          )}
          {isSuperAdmin && <HomepageManager />}
        </section>
      ) : queue.isError || lineError || catalog.isError ? (
        <EmptyState icon={Inbox} title="No se pudieron cargar las solicitudes"
          action={{ label: "Reintentar", onClick: () => {
            if (lineError) void lines.refetch();
            if (catalog.isError) void catalog.refetch();
            if (queue.isError) void queue.refetch();
          } }} />
      ) : !ready || catalog.isPending ? <Skeleton label="Cargando solicitudes" /> : (
        <article className="panel grid min-w-0 gap-4" aria-label="Solicitudes recibidas">
          <div className="filter-bar">
            <label className="form-field">Buscar solicitud
              <input type="search" placeholder="Número, nombre, correo o servicio" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label className="form-field">Servicio
              <select value={serviceId} onChange={(e) => navigate(status, e.target.value)}>
                <option value="">Todos los servicios</option>
                {services.filter((s) => countByService.has(s.id) || String(s.id) === serviceId)
                  .map((s) => <option value={s.id} key={s.id}>{s.title}</option>)}
              </select>
            </label>
            {(status !== "all" || serviceId || requestId || query) && <Button variant="link" onClick={() => { setQuery(""); navigate("all"); }}>Quitar filtros</Button>}
          </div>
          {requestId ? <p role="status">Solicitud #{requestId}</p> : (
            <div role="group" aria-label="Estado de la solicitud" className="flex flex-wrap gap-2">
              {statuses.map(({ id, label }) => (
                <Button key={id} variant={id === status ? "primary" : "ghost"} aria-pressed={id === status}
                  onClick={() => navigate(id, serviceId)}>
                  {label} <span className="tabular-nums">{id === "all" ? selected.length : selected.filter((r) => r.status === id).length}</span>
                </Button>
              ))}
            </div>
          )}
          {!filtered.length ? (
            <EmptyState icon={Inbox} title={requests.length || requestId || serviceId ? "Ninguna solicitud coincide con los filtros" : "Aún no hay solicitudes"} />
          ) : (
            <div className="data-table min-w-0">
              <table className="[overflow-wrap:anywhere]">
                <caption className="sr-only">Solicitudes recibidas</caption>
                <thead className="max-[1260px]:sr-only"><tr>
                  <th scope="col">Solicitante</th><th scope="col">Servicio</th><th scope="col">Estado</th>
                  <th scope="col">Fecha</th>{(canManage || canRead("projects")) && <th scope="col">Seguimiento</th>}
                </tr></thead>
                <tbody>{filtered.map((req) => {
                  const open = !req.project_id && (req.status === "NEW" || req.status === "REVIEW");
                  return (
                    <tr key={req.id}>
                      <td><strong>#{req.id} · {req.requester_name}</strong><div className="muted-small">{req.requester_email}</div></td>
                      <td>
                        {serviceName(req.service_id)}
                        {req.message && <details className="mt-1" open={!!requestId}><summary className="cursor-pointer">Mensaje<span className="sr-only"> de la solicitud #{req.id}</span></summary>
                          <p className="whitespace-pre-line">{req.message}</p>
                        </details>}
                      </td>
                      <td data-label="Estado">
                        {req.status === "NEW" ? <span className="badge badge-pending">Nueva</span>
                          : req.status === "REVIEW" ? <span className="badge badge-draft">En revisión</span>
                          : <span className="badge badge-archived">{req.status === "CLOSED" ? "Cerrada" : req.status}</span>}
                      </td>
                      <td data-label="Fecha"><DateLabel value={req.created_at} /></td>
                      {(canManage || canRead("projects")) && <td>
                        <div className="flex flex-wrap gap-2" role="group" aria-label={`Seguimiento de la solicitud #${req.id}`}>
                          {req.project_id && canRead("projects") && (
                            <Link href={`/dashboard/projects/${req.project_id}`} className="underline">Proyecto #{req.project_id}</Link>
                          )}
                          {canManage && open && <>
                            {req.status === "NEW" && <Button className="button-sm" variant="secondary" disabled={updating}
                              onClick={() => handleStatusChange(req, "REVIEW")}>Revisar</Button>}
                            {assignButton(req.service_id)}
                            {canConvert && serviceMap.get(req.service_id)?.area_id && (
                              <Button className="button-sm" disabled={updating} onClick={() => { setConvertReq(req); setConvertForm({ project_type_id: "", client_id: "", name: "" }); }}>
                                <FolderPlus size={16} aria-hidden="true" /> Convertir en proyecto
                              </Button>
                            )}
                            <Button className="button-sm" variant="ghost" disabled={updating} onClick={() => handleStatusChange(req, "CLOSED")}>Cerrar</Button>
                          </>}
                        </div>
                      </td>}
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        </article>
      )}

      {canManage && assignment && serviceMap.has(assignment.serviceId) && !serviceMap.get(assignment.serviceId)?.area_id && (
        <Modal isOpen size="simple" title="Asignar área" onClose={() => { if (!assigning) setAssignment(null); }}>
          <div className="entity-form">
            <p>El área se asigna una sola vez a <strong>{serviceName(assignment.serviceId)}</strong> y se usará en todas sus solicitudes.</p>
            {areaSelector(assignment.areaId, (areaId) => setAssignment({ ...assignment, areaId }))}
            <div className="form-actions">
              <Button variant="secondary" disabled={assigning} onClick={() => setAssignment(null)}>Cancelar</Button>
              <Button loading={assigning} disabled={!available(assignment.areaId)} onClick={handleAssignArea}>Guardar área</Button>
            </div>
          </div>
        </Modal>
      )}

      {editing && <ServiceEditor key={editing.id} service={editing} canPublish={isSuperAdmin} onClose={() => setEditingId(null)} />}

      {/* Conversión a proyecto */}
      <Modal isOpen={canConvert && !!convertReq} title="Convertir solicitud en proyecto" onClose={() => setConvertReq(null)}>
        {canConvert && convertReq && (
          <div className="entity-form">
            <p className="muted-small" style={{ margin: 0 }}>
              {convertReq.requester_name} pidió <strong>{serviceName(convertReq.service_id)}</strong>.
              El proyecto se crea en planificación, con el área del servicio, y la solicitud queda cerrada y enlazada.
            </p>
            {(types.isError || (!convertReq.client_id && clients.isError)) &&
              <p role="alert">No se pudo cargar la información del proyecto. Cierra el formulario y vuelve a intentarlo.</p>}
            {types.isSuccess && !types.data.some((t) => t.is_active) && <p role="status">No hay tipos de proyecto activos.</p>}
            {!convertReq.client_id && clients.isSuccess && !clients.data.length && <p role="status">Registra primero al cliente en Comercial.</p>}
            <select aria-label="Tipo de proyecto" value={convertForm.project_type_id} onChange={(e) => setConvertForm((f) => ({ ...f, project_type_id: e.target.value }))}>
              <option value="">Tipo de proyecto *</option>
              {types.data?.filter((t) => t.is_active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {!convertReq.client_id && (
              <select aria-label="Cliente" value={convertForm.client_id} onChange={(e) => setConvertForm((f) => ({ ...f, client_id: e.target.value }))}>
                <option value="">Cliente * (llegó del formulario público)</option>
                {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
              </select>
            )}
            <input
              value={convertForm.name}
              onChange={(e) => setConvertForm((f) => ({ ...f, name: e.target.value }))}
              aria-label="Nombre del proyecto (opcional)" placeholder="Nombre del proyecto (opcional)"
              maxLength={160}
            />
            <button className="button button-primary" type="button" disabled={converting || !types.isSuccess || !convertForm.project_type_id ||
              (!convertReq.client_id && (!clients.isSuccess || !convertForm.client_id)) ||
              (!!convertForm.name.trim() && convertForm.name.trim().length < 3)} onClick={handleConvert}>
              {converting ? "Creando proyecto…" : "Crear proyecto"}
            </button>
          </div>
        )}
      </Modal>

      {/* Alta de servicio */}
      <Modal isOpen={canManage && createOpen} title="Nuevo servicio" onClose={() => setCreateOpen(false)}>
        <div className="entity-form">
          <label className="form-field">Nombre del servicio *
            <input required
              minLength={2} maxLength={120} value={createForm.title}
              onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
            />
          </label>
          {canManage && createOpen && areaSelector(createForm.areaId, (areaId) => setCreateForm((prev) => ({ ...prev, areaId })), true)}
          <label className="form-field">Categoría (opcional)
            <input
              maxLength={80} value={createForm.category}
              onChange={(e) => setCreateForm((f) => ({ ...f, category: e.target.value }))}
            />
          </label>
          <label className="form-field">Resumen (opcional)
            <input
              maxLength={255} value={createForm.summary}
              onChange={(e) => setCreateForm((f) => ({ ...f, summary: e.target.value }))}
            />
          </label>
          <label className="form-field">Descripción (opcional)
            <textarea
              maxLength={1000} value={createForm.description}
              onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
              rows={4}
            />
          </label>
          <label className="form-field">Precio referencial (opcional)
            <input
              maxLength={80} value={createForm.price_label}
              onChange={(e) => setCreateForm((f) => ({ ...f, price_label: e.target.value }))}
            />
          </label>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", padding: "4px 0" }}>
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={createForm.active}
                onChange={(e) => setCreateForm((f) => ({ ...f, active: e.target.checked }))}
              />
              <span className="toggle-track"><span className="toggle-thumb" /></span>
              <span style={{ fontSize: "0.85rem", color: createForm.active ? "var(--success)" : "var(--muted)" }}>
                {createForm.active ? "Activo" : "Inactivo"}
              </span>
            </label>
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={createForm.is_public}
                onChange={(e) => setCreateForm((f) => ({ ...f, is_public: e.target.checked }))}
              />
              <span className="toggle-track"><span className="toggle-thumb" /></span>
              <span style={{ fontSize: "0.85rem", color: createForm.is_public ? "var(--primary)" : "var(--muted)" }}>
                {!createForm.is_public ? "Solo interno" : isSuperAdmin ? "Público en /servicios" : "Público cuando se apruebe"}
              </span>
            </label>
          </div>
          <div className="form-actions">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button loading={createSaving} disabled={createForm.title.trim().length < 2 ||
              (!!createForm.areaId && !available(createForm.areaId))} onClick={handleCreateService}>Crear servicio</Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
