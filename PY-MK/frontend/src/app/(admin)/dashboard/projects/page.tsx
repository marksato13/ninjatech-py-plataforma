"use client";

import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  AreaItem,
  DashboardClient,
  deleteProject,
  getAllProjectMembers,
  getAreas,
  getClients,
  getMisLineas,
  getProducts,
  getProjectTypes,
  getProjects,
  getProjectSummaries,
  getServices,
  ProductItem,
  ProjectItem,
  ProjectMemberItem,
  ProjectTypeItem,
  ServiceItem,
  updateProject,
} from "@/lib/api";
import { FolderKanban, LayoutGrid, List as ListIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { lineaDeProyecto, mapaDeAreas, proyectoEnModo } from "@/lib/lineas";
import { NOMBRE_MODO } from "@/lib/modo";
import { isOpenProject } from "@/lib/dashboard-filters";
import { useDashboardList } from "@/lib/hooks/use-dashboard-list";

import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { ProjectForm } from "@/components/forms/project-form";
import { Modal } from "@/components/ui/modal";
import { EditarProyecto } from "@/components/proyectos/editar-proyecto";
import { EquipoProyecto } from "@/components/proyectos/equipo-proyecto";
import { memberLabel, TeamReadNotice } from "@/components/proyectos/project-team";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { fechaCorta, TarjetaProyecto } from "@/components/proyectos/tarjeta-proyecto";
import { getProjectStatusLabel } from "@/lib/labels";
import { LoadingState } from "@/components/ui/query-state";

// Clave propia: esta página guarda un objeto y QK.projects() guarda una lista. Compartirla rompía el
// inicio al volver. Cuelga de QK.projects() para que las invalidaciones sigan llegando.
const CLAVE = QK.projectsPage();

const PROJECT_FILTERS = ["ongoing", "planning", "active", "paused", "completed"];

export default function DashboardProjectsPage() {
  return <Suspense fallback={<p role="status">Cargando proyectos…</p>}><ProjectsRoute /></Suspense>;
}

function ProjectsRoute() {
  const list = useDashboardList(PROJECT_FILTERS, "all");
  if (list.accessPending) return <p role="status">Consultando acceso a proyectos…</p>;
  if (!list.canReadProjects) return <p role="alert">No se puede consultar el listado de proyectos con tu acceso actual.</p>;
  return <ProjectList list={list} />;
}

function ProjectList({ list }: { list: ReturnType<typeof useDashboardList> }) {
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [ventana, setVentana] = useState<{ que: "ver" | "editar" | "equipo"; id: number } | null>(null);
  const cerrar = () => setVentana(null);
  const { status: statusFilter, mode: modo } = list;
  const [viewMode, setViewMode] = useState<"list" | "kanban">("list");
  const [typeFilter, setTypeFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState("all");
  const currentUser  = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin      = currentUser?.role === "admin" || isSuperAdmin;
  const queryClient = useQueryClient();
  const summaries = useQuery({
    queryKey: QK.projectSummaries(currentUser?.id ?? 0),
    queryFn: getProjectSummaries,
    enabled: currentUser?.role === "admin",
  });
  const emptyClients = useMemo<DashboardClient[]>(() => [], []);
  const emptyAreas = useMemo<AreaItem[]>(() => [], []);
  const emptyTypes = useMemo<ProjectTypeItem[]>(() => [], []);
  const emptyServices = useMemo<ServiceItem[]>(() => [], []);
  const emptyProducts = useMemo<ProductItem[]>(() => [], []);
  const emptyProjects = useMemo<ProjectItem[]>(() => [], []);
  const { data, isLoading, error: queryError } = useQuery({
    queryKey: CLAVE,
    queryFn: async () => {
      const [projects, clients, areas, types, services, products] = await Promise.all([
        getProjects(),
        list.canReadClients ? getClients() : [],
        getAreas(),
        getProjectTypes(),
        list.canReadServices ? getServices() : [],
        getProducts(),
      ]);
      return { projects, clients, areas, types, services, products };
    },
  });

  const loadError = queryError ? (queryError instanceof Error ? queryError.message : "No se pudo cargar proyectos") : "";

  const items = data?.projects ?? emptyProjects;

  // P-05: cargar miembros de proyectos
  const { nivelDeRuta } = useMiAcceso();
  const teamQuery = useQuery<ProjectMemberItem[]>({
    queryKey: QK.projectMembersAll(currentUser?.id),
    queryFn: () => getAllProjectMembers(),
    enabled: isAdmin,
  });
  const membersByProject = useMemo(() => {
    const m: Record<number, ProjectMemberItem[]> = {};
    if (!isAdmin || !teamQuery.isSuccess) return m;
    for (const mb of teamQuery.data) {
      if (!m[mb.project_id]) m[mb.project_id] = [];
      m[mb.project_id].push(mb);
    }
    return m;
  }, [isAdmin, teamQuery.isSuccess, teamQuery.data]);

  // P-02: cambiar estado inline
  async function handleStatusChange(projectId: number, status: string) {
    try {
      const updated = await updateProject(projectId, { status });
      queryClient.setQueryData(CLAVE, (current?: {
        projects: ProjectItem[];
        clients: DashboardClient[];
        areas: AreaItem[];
        types: ProjectTypeItem[];
        services: ServiceItem[];
        products: ProductItem[];
      }) => current ? { ...current, projects: current.projects.map((p) => p.id === projectId ? updated : p) } : current);
      queryClient.invalidateQueries({ queryKey: QK.projects(), exact: true });
      notifySuccess("Estado actualizado");
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    }
  }
  const clients = list.canReadClients ? data?.clients ?? emptyClients : emptyClients;
  const areas = data?.areas ?? emptyAreas;
  const projectTypes = data?.types ?? emptyTypes;
  const services = list.canReadServices ? data?.services ?? emptyServices : emptyServices;
  const products = data?.products ?? emptyProducts;


  async function handleDelete({ id: projectId, name }: ProjectItem) {
    const confirmed = await confirmDelete({
      title: `¿Eliminar «${name}»?`,
      text: "No se puede deshacer. Si tiene equipo, pagos, requisitos u otros datos, no se eliminará.",
    });
    if (!confirmed) return;
    try {
      await deleteProject(projectId);
      queryClient.setQueryData(CLAVE, (current?: {
        projects: ProjectItem[];
        clients: DashboardClient[];
        areas: AreaItem[];
        types: ProjectTypeItem[];
        services: ServiceItem[];
        products: ProductItem[];
      }) => {
        if (!current) return current;
        return { ...current, projects: current.projects.filter((item) => item.id !== projectId) };
      });
      queryClient.invalidateQueries({ queryKey: QK.projects(), exact: true });
      notifySuccess("Proyecto eliminado");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo eliminar el proyecto";
      setError(message);
      notifyError("No se pudo eliminar el proyecto", message);
    }
  }

  const clientMap = useMemo(() => new Map(clients.map((item) => [item.id, item.company_name])), [clients]);
  const areaMap = useMemo(() => new Map(areas.map((item) => [item.id, item.name])), [areas]);
  const typeMap = useMemo(() => new Map(projectTypes.map((item) => [item.id, item.name])), [projectTypes]);
  const serviceMap = useMemo(() => new Map(services.map((item) => [item.id, item.title])), [services]);
  const productMap = useMemo(() => new Map(products.map((item) => [item.id, item.name])), [products]);

  const STATUS_COLOR: Record<string, string> = {
    planning:  "var(--primary)",
    active:    "var(--success)",
    paused:    "var(--warning)",
    completed: "var(--muted)",
  };

  const { data: misLineas = [] } = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, enabled: isAdmin });
  const gestiona = (p: ProjectItem) => nivelDeRuta(`/dashboard/projects/${p.id}`) === "write"
    && (isSuperAdmin || (isAdmin && (!p.line_id || misLineas.some((x) => x.id === p.line_id))));
  // Un asignado de otra línea ve el proyecto, pero no la ficha del cliente.
  const nombreCliente = (p: ProjectItem) => (p.client_id ? clientMap.get(p.client_id) ?? "Cliente de otra línea" : "Sin cliente");
  const abierto = ventana && !loadError ? items.find((p) => p.id === ventana.id) ?? null : null;

  function guardarEnCache(nuevo: ProjectItem) {
    queryClient.setQueryData<NonNullable<typeof data>>(CLAVE, (c) => c && { ...c, projects: c.projects.map((p) => (p.id === nuevo.id ? nuevo : p)) });
    queryClient.invalidateQueries({ queryKey: QK.projects(), exact: true });
    queryClient.invalidateQueries({ queryKey: QK.project(nuevo.id) });
  }

  // Modo Ninja Sec / Ninja Dev (plan 34): solo filtra la vista.
  const areasPorId = mapaDeAreas(data?.areas);
  const itemsDelModo = items.filter((item) => proyectoEnModo(item, areasPorId, modo));

  const filteredItems = itemsDelModo.filter((item) => {
    const statusMatch = statusFilter === "ongoing" ? isOpenProject(item) : statusFilter === "all" || item.status === statusFilter;
    const typeMatch = typeFilter === "all" ? true : String(item.project_type_id || "") === typeFilter;
    const clientMatch = clientFilter === "all" ? true : String(item.client_id || "") === clientFilter;
    const areaMatch = areaFilter === "all" ? true : String(item.area_id || "") === areaFilter;
    return statusMatch && typeMatch && clientMatch && areaMatch;
  });

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Proyectos</h2>
          {list.localLine ? (
            <button className="button button-ghost button-sm" type="button" onClick={list.clearLine}>
              Quitar filtro de {NOMBRE_MODO[modo]}
            </button>
          ) : <AvisoModo modo={modo} visibles={itemsDelModo.length} total={items.length} />}
        </div>
      </div>

      {summaries.isError && <p role="alert" className="form-error">No se pudieron consultar los resúmenes.</p>}
      {currentUser?.role === "admin" && summaries.isSuccess && summaries.data.length ? (
        <section className="panel" aria-labelledby="summary-heading">
          <h3 id="summary-heading">Otros proyectos de tus líneas</h3>
          <p className="muted-small">Solo resumen. El detalle está reservado al equipo.</p>
          <dl className="divide-y divide-[var(--line)]">
            {summaries.data.map(({ name, summary }, index) => (
              <div className="grid gap-1 py-3 [overflow-wrap:anywhere] md:grid-cols-[minmax(10rem,1fr)_3fr]" key={index}>
                <dt className="font-semibold">{name}</dt>
                <dd className="m-0 text-[var(--muted)]">{summary || "Sin resumen compartido"}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      <div className="split-grid">
        <article className="panel min-w-0">
          <div className="panel-head">
            <div>
              <h3>Proyectos con acceso</h3>
              {!isLoading && !loadError && <p className="muted-small" role="status">
                {filteredItems.length} {filteredItems.length === 1 ? "proyecto" : "proyectos"}
                {statusFilter === "ongoing" && " en planificación, activos o en pausa"}
              </p>}
            </div>
            <div className="panel-actions">
              <select aria-label="Estado del proyecto" value={statusFilter} onChange={(event) => list.setStatus(event.target.value)}>
                <option value="all">Todos los estados</option>
                <option value="ongoing">En curso</option>
                <option value="planning">Planificación</option>
                <option value="active">Activo</option>
                <option value="paused">En pausa</option>
                <option value="completed">Completado</option>
              </select>
              <select aria-label="Todos los tipos" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                <option value="all">Todos los tipos</option>
                {projectTypes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <select aria-label="Todos los clientes" value={clientFilter} onChange={(event) => setClientFilter(event.target.value)}>
                <option value="all">Todos los clientes</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.company_name}
                  </option>
                ))}
              </select>
              <select aria-label="Todas las áreas" value={areaFilter} onChange={(event) => setAreaFilter(event.target.value)}>
                <option value="all">Todas las áreas</option>
                {areas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </select>
              <div style={{ display: "flex", border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden" }}>
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  title="Vista lista"
                  aria-label="Vista lista"
                  aria-pressed={viewMode === "list"}
                  style={{ padding: "6px 10px", background: viewMode === "list" ? "var(--primary)" : "transparent", color: viewMode === "list" ? "#fff" : "var(--muted)", border: "none", cursor: "pointer" }}
                >
                  <ListIcon size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("kanban")}
                  title="Vista Kanban"
                  aria-label="Vista Kanban"
                  aria-pressed={viewMode === "kanban"}
                  style={{ padding: "6px 10px", background: viewMode === "kanban" ? "var(--primary)" : "transparent", color: viewMode === "kanban" ? "#fff" : "var(--muted)", border: "none", cursor: "pointer" }}
                >
                  <LayoutGrid size={15} />
                </button>
              </div>
              {isAdmin && (
                <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>
                  Nuevo proyecto
                </button>
              )}
            </div>
          </div>
          {error || loadError ? <p className="form-error" role="alert">{error || loadError}</p> : null}
          {isAdmin && !teamQuery.isSuccess && !loadError && filteredItems.length > 0 && (
            <TeamReadNotice query={teamQuery} resource="los equipos" />
          )}
          {(() => {
            const renderCard = (item: ProjectItem) => (
              <TarjetaProyecto
                key={item.id}
                proyecto={item}
                cliente={nombreCliente(item)}
                familia={lineaDeProyecto(item, areasPorId)}
                etiquetas={[
                  typeMap.get(item.project_type_id || 0), areaMap.get(item.area_id || 0),
                  serviceMap.get(item.service_id || 0), productMap.get(item.product_id || 0),
                ].filter((x): x is string => !!x)}
                equipo={isAdmin && teamQuery.isSuccess ? membersByProject[item.id] ?? [] : undefined}
                edita={isAdmin}
                gestiona={gestiona(item)}
                elimina={isSuperAdmin}
                onVer={() => setVentana({ que: "ver", id: item.id })}
                onEditar={() => setVentana({ que: "editar", id: item.id })}
                onEquipo={() => setVentana({ que: "equipo", id: item.id })}
                onEliminar={() => handleDelete(item)}
                onEstado={(estado) => handleStatusChange(item.id, estado)}
              />
            );

            if (isLoading) {
              return <LoadingState>Cargando proyectos…</LoadingState>;
            }
            if (loadError) return null;
            if (filteredItems.length === 0 && items.length > 0) {
              return <div className="empty-state">Ningún proyecto coincide con los filtros.</div>;
            }
            if (filteredItems.length === 0) {
              return (
                <EmptyState
                  icon={FolderKanban}
                  title={summaries.data?.length ? "Aún no tienes proyectos asignados" : "Aún no hay proyectos"}
                  description="Un proyecto agrupa el trabajo para un cliente: miembros, requerimientos y entregables."
                  action={isAdmin ? { label: "Nuevo proyecto", onClick: () => setCreateOpen(true) } : undefined}
                />
              );
            }
            if (viewMode === "kanban") {
              const KANBAN_COLUMNS: { key: string; label: string }[] = [
                { key: "planning",  label: "Planificación" },
                { key: "active",    label: "Activos" },
                { key: "paused",    label: "En pausa" },
                { key: "completed", label: "Completados" },
              ];
              return (
                <div role="region" aria-label="Tablero de proyectos" tabIndex={0} style={{ display: "grid", gridTemplateColumns: `repeat(${KANBAN_COLUMNS.length}, minmax(260px, 1fr))`, gap: 12, overflowX: "auto" }}>
                  {KANBAN_COLUMNS.map((col) => {
                    const colItems = filteredItems.filter((i) => (i.status ?? "").toLowerCase() === col.key);
                    const color = STATUS_COLOR[col.key] ?? "var(--line)";
                    return (
                      <div key={col.key} style={{
                        background: `color-mix(in srgb, ${color} 6%, transparent)`,
                        border: `1px solid color-mix(in srgb, ${color} 20%, transparent)`,
                        borderTop: `3px solid ${color}`,
                        borderRadius: 12,
                        padding: "12px 10px",
                        minHeight: 200,
                      }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                          <span style={{ fontWeight: 700, fontSize: "0.82rem", color: "var(--text)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                            {col.label}
                          </span>
                          <span style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color: "var(--text)", borderRadius: 20, padding: "1px 8px", fontSize: "0.72rem", fontWeight: 700 }}>
                            {colItems.length}
                          </span>
                        </div>
                        <div style={{ display: "grid", gap: 10 }}>
                          {colItems.length === 0 ? (
                            <span style={{ color: "var(--muted)", fontSize: "0.78rem", textAlign: "center", padding: "16px 0" }}>Sin proyectos</span>
                          ) : (
                            colItems.map((item) => renderCard(item))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            }
            return (
              <div className="card-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(320px, 100%), 1fr))" }}>
                {filteredItems.map((item) => renderCard(item))}
              </div>
            );
          })()}
        </article>

        <Modal isOpen={createOpen} title="Nuevo proyecto" onClose={() => setCreateOpen(false)}>
          <ProjectForm
            onCreated={(project) => {
              queryClient.setQueryData(CLAVE, (current?: {
                projects: ProjectItem[];
                clients: DashboardClient[];
                areas: AreaItem[];
                types: ProjectTypeItem[];
                services: ServiceItem[];
                products: ProductItem[];
              }) => {
                if (!current) {
                  return {
                    projects: [project],
                    clients,
                    areas,
                    types: projectTypes,
                    services,
                    products,
                  };
                }
                return { ...current, projects: [...current.projects, project] };
              });
              queryClient.invalidateQueries({ queryKey: QK.projects(), exact: true });
              setCreateOpen(false);
            }}
          />
        </Modal>
        <Modal
          isOpen={!!abierto}
          title={abierto ? (ventana?.que === "editar" ? `Editar ${abierto.name}` : ventana?.que === "equipo" ? `Equipo de ${abierto.name}` : abierto.name) : undefined}
          onClose={cerrar}
          footer={abierto && ventana?.que === "ver" ? (
            <>
              {isAdmin ? <button className="button button-ghost" type="button" onClick={() => setVentana({ que: "editar", id: abierto.id })}>Editar</button> : null}
              <Link className="button button-primary" href={`/dashboard/projects/${abierto.id}`}>Abrir proyecto</Link>
            </>
          ) : undefined}
        >
          {abierto && ventana?.que === "editar" ? (
            <EditarProyecto
              key={abierto.id}
              proyecto={abierto}
              areas={areas}
              tipos={projectTypes}
              servicios={services}
              productos={products}
              onGuardado={(nuevo) => { guardarEnCache(nuevo); cerrar(); }}
              onCancelar={cerrar}
            />
          ) : null}
          {abierto && ventana?.que === "equipo" && gestiona(abierto) ? <EquipoProyecto proyectoId={abierto.id} /> : null}
          {abierto && ventana?.que === "ver" ? (
            <div className="card-meta">
              {([
                ["Estado", getProjectStatusLabel(abierto.status)],
                ["Línea", abierto.line_name || "Sin línea"],
                ["Cliente", nombreCliente(abierto)],
                ["Tipo", typeMap.get(abierto.project_type_id || 0) || "Sin tipo"],
                ["Área", areaMap.get(abierto.area_id || 0) || "Sin área"],
                ["Servicio", serviceMap.get(abierto.service_id || 0) || "Sin servicio"],
                ["Producto", productMap.get(abierto.product_id || 0) || "Sin producto"],
                ["Presupuesto", abierto.budget_label || "Por completar"],
                ["Inicio", fechaCorta(abierto.start_date) || "Por completar"],
                ["Fin", fechaCorta(abierto.end_date) || "Por completar"],
                ...(isAdmin ? [["Equipo", teamQuery.isSuccess
                  ? (membersByProject[abierto.id] ?? []).map(memberLabel).join(", ") || "Sin asignar"
                  : <TeamReadNotice key="equipo" query={teamQuery} />] as const] : []),
                ["Descripción", abierto.description || "Sin descripción"],
              ] as const).map(([k, v]) => (
                <div key={k}>
                  <span className="card-label">{k}</span>
                  {typeof v === "string" ? <span>{v}</span> : v}
                </div>
              ))}
            </div>
          ) : null}
        </Modal>
      </div>
    </section>
  );
}
