"use client";

import { Suspense, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { AltaProyecto } from "@/components/proyectos/listado/alta";
import { agruparPorProyecto, filtrarProyectos, leerFiltros, PROJECT_FILTERS, urlConFiltro, type ClaveFiltro, type DatosListado } from "@/components/proyectos/listado/datos";
import { FiltrosProyectos } from "@/components/proyectos/listado/filtros";
import { ListadoProyectos } from "@/components/proyectos/listado/listado";
import { ResumenesDeLinea } from "@/components/proyectos/listado/resumenes";
import { VentanaProyecto, type QueVentana } from "@/components/proyectos/listado/ventana";
import { memberLabel, TeamReadNotice } from "@/components/proyectos/project-team";
import { TarjetaProyecto } from "@/components/proyectos/tarjeta-proyecto";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import {
  deleteProject, getAllProjectMembers, getAreas, getClients, getMisLineas, getProducts, getProjectSummaries, getProjectTypes,
  getProjects, getServices, updateProject, type ProjectItem, type ProjectMemberItem,
} from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { useDashboardList } from "@/lib/hooks/use-dashboard-list";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { lineaDeProyecto, mapaDeAreas, proyectoEnModo } from "@/lib/lineas";
import { NOMBRE_MODO } from "@/lib/modo";
import { QK } from "@/lib/query-keys";

// Clave propia: esta página guarda un objeto y QK.projects() guarda una lista. Compartirla rompía el
// inicio al volver. Cuelga de QK.projects() para que las invalidaciones sigan llegando.
const CLAVE = QK.projectsPage();
const NINGUNO: never[] = [];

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
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { nivelDeRuta } = useMiAcceso();
  const currentUser = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin = currentUser?.role === "admin" || isSuperAdmin;
  const { status: statusFilter, mode: modo } = list;
  const filtros = leerFiltros(params);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [ventana, setVentana] = useState<{ que: QueVentana; id: number } | null>(null);

  const summaries = useQuery({ queryKey: QK.projectSummaries(currentUser?.id ?? 0), queryFn: getProjectSummaries, enabled: currentUser?.role === "admin" });
  const listado = useQuery({
    queryKey: CLAVE,
    queryFn: async (): Promise<DatosListado> => {
      const [projects, clients, areas, types, services, products] = await Promise.all([
        getProjects(), list.canReadClients ? getClients() : [], getAreas(), getProjectTypes(), list.canReadServices ? getServices() : [], getProducts(),
      ]);
      return { projects, clients, areas, types, services, products };
    },
  });
  // P-05: miembros de los proyectos.
  const teamQuery = useQuery<ProjectMemberItem[]>({ queryKey: QK.projectMembersAll(currentUser?.id), queryFn: () => getAllProjectMembers(), enabled: isAdmin });
  const { data: misLineas = NINGUNO } = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, enabled: isAdmin });

  const data = listado.error ? undefined : listado.data;
  const items = data?.projects ?? NINGUNO;
  const clients = list.canReadClients ? data?.clients ?? NINGUNO : NINGUNO;
  const areas = data?.areas ?? NINGUNO;
  const projectTypes = data?.types ?? NINGUNO;
  const services = list.canReadServices ? data?.services ?? NINGUNO : NINGUNO;
  const products = data?.products ?? NINGUNO;
  const membersByProject = useMemo(() => agruparPorProyecto(isAdmin && teamQuery.isSuccess ? teamQuery.data : NINGUNO), [isAdmin, teamQuery.isSuccess, teamQuery.data]);

  const nombres = useMemo(() => ({
    cliente: new Map(clients.map((item) => [item.id, item.company_name])),
    tipo: new Map(projectTypes.map((item) => [item.id, item.name])),
    area: new Map(areas.map((item) => [item.id, item.name])),
    servicio: new Map(services.map((item) => [item.id, item.title])),
    producto: new Map(products.map((item) => [item.id, item.name])),
  }), [clients, projectTypes, areas, services, products]);
  const etiqueta = (p: ProjectItem, que: "tipo" | "area" | "servicio" | "producto") => nombres[que]
    .get({ tipo: p.project_type_id, area: p.area_id, servicio: p.service_id, producto: p.product_id }[que] || 0);
  // Un asignado de otra línea ve el proyecto, pero no la ficha del cliente.
  const nombreCliente = (p: ProjectItem) => (p.client_id ? nombres.cliente.get(p.client_id) ?? "Cliente de otra línea" : "Sin cliente");
  const gestiona = (p: ProjectItem) => nivelDeRuta(`/dashboard/projects/${p.id}`) === "write"
    && (isSuperAdmin || (isAdmin && (!p.line_id || misLineas.some((x) => x.id === p.line_id))));

  // Modo Ninja Sec / Ninja Dev (plan 34): solo filtra la vista.
  const areasPorId = mapaDeAreas(data?.areas);
  const itemsDelModo = items.filter((item) => proyectoEnModo(item, areasPorId, modo));
  const filteredItems = filtrarProyectos(itemsDelModo, statusFilter, filtros);
  const abierto = ventana ? items.find((p) => p.id === ventana.id) ?? null : null;

  const cambiarFiltro = (clave: ClaveFiltro, valor: string) => router.replace(urlConFiltro(path, params.toString(), clave, valor), { scroll: false });
  function quitarFiltros() {
    const sin = new URLSearchParams(params.toString());
    for (const clave of ["tipo", "cliente", "area", "status"]) sin.delete(clave);
    router.replace(sin.size ? `${path}?${sin}` : path, { scroll: false });
  }
  function cambiarProyectos(cambio: (projects: ProjectItem[]) => ProjectItem[]) {
    queryClient.setQueryData<DatosListado>(CLAVE, (c) => c && { ...c, projects: cambio(c.projects) });
    queryClient.invalidateQueries({ queryKey: QK.projects(), exact: true });
  }
  // P-02: cambiar estado desde la tarjeta.
  async function handleStatusChange(projectId: number, status: string) {
    try {
      const updated = await updateProject(projectId, { status });
      cambiarProyectos((projects) => projects.map((p) => (p.id === projectId ? updated : p)));
      notifySuccess("Estado actualizado");
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    }
  }
  async function handleDelete({ id: projectId, name }: ProjectItem) {
    const confirmed = await confirmDelete({ title: `¿Eliminar «${name}»?`, text: "No se puede deshacer. Si tiene equipo, pagos, requisitos u otros datos, no se eliminará." });
    if (!confirmed) return;
    try {
      await deleteProject(projectId);
      setError("");
      cambiarProyectos((projects) => projects.filter((item) => item.id !== projectId));
      notifySuccess("Proyecto eliminado");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo eliminar el proyecto";
      setError(message);
      notifyError("No se pudo eliminar el proyecto", message);
    }
  }
  function creado(project: ProjectItem) {
    queryClient.setQueryData<DatosListado>(CLAVE, (c) => c ? { ...c, projects: [...c.projects, project] }
      : { projects: [project], clients, areas, types: projectTypes, services, products });
    queryClient.invalidateQueries({ queryKey: QK.projects(), exact: true });
  }
  function guardado(nuevo: ProjectItem) {
    cambiarProyectos((projects) => projects.map((p) => (p.id === nuevo.id ? nuevo : p)));
    queryClient.invalidateQueries({ queryKey: QK.project(nuevo.id) });
  }

  const tarjeta = (item: ProjectItem) => (
    <TarjetaProyecto key={item.id} proyecto={item} cliente={nombreCliente(item)} familia={lineaDeProyecto(item, areasPorId)}
      etiquetas={(["tipo", "area", "servicio", "producto"] as const).map((que) => etiqueta(item, que)).filter((x): x is string => !!x)}
      equipo={isAdmin && teamQuery.isSuccess ? membersByProject.get(item.id) ?? [] : undefined}
      edita={isAdmin} gestiona={gestiona(item)} elimina={isSuperAdmin}
      onVer={() => setVentana({ que: "ver", id: item.id })} onEditar={() => setVentana({ que: "editar", id: item.id })}
      onEquipo={() => setVentana({ que: "equipo", id: item.id })} onEliminar={() => handleDelete(item)} onEstado={(estado) => handleStatusChange(item.id, estado)} />
  );
  const cargado = !listado.isLoading && !listado.error;
  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Proyectos</h2>
          {list.localLine ? (
            <button className="button button-ghost button-sm" type="button" onClick={list.clearLine}>Quitar filtro de {NOMBRE_MODO[modo]}</button>
          ) : <AvisoModo modo={modo} visibles={itemsDelModo.length} total={items.length} />}
        </div>
      </div>
      <ResumenesDeLinea consulta={summaries} />
      <div className="split-grid">
        <article className="panel min-w-0">
          <div className="panel-head">
            <div>
              <h3>Proyectos con acceso</h3>
              {cargado && <p className="muted-small" role="status">
                {filteredItems.length} {filteredItems.length === 1 ? "proyecto" : "proyectos"}{statusFilter === "ongoing" && " en planificación, activos o en pausa"}
              </p>}
            </div>
            <div className="panel-actions">
              <FiltrosProyectos estado={statusFilter} onEstado={list.setStatus} filtros={filtros} onFiltro={cambiarFiltro} catalogos={{ tipos: projectTypes, clientes: clients, areas }} />
              {isAdmin && <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>Nuevo proyecto</button>}
            </div>
          </div>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {isAdmin && !teamQuery.isSuccess && cargado && filteredItems.length > 0 && <TeamReadNotice query={teamQuery} resource="los equipos" />}
          <ListadoProyectos proyectos={filteredItems} hayProyectos={items.length > 0} vista={filtros.vista}
            carga={{ cargando: listado.isLoading, error: listado.error, reintentando: listado.isFetching, onReintentar: () => void listado.refetch() }}
            vacio={{ titulo: summaries.data?.length ? "Aún no tienes proyectos asignados" : "Aún no hay proyectos", onCrear: isAdmin ? () => setCreateOpen(true) : undefined }}
            onQuitarFiltros={quitarFiltros} tarjeta={tarjeta} />
        </article>
        <AltaProyecto abierto={createOpen} onCerrar={() => setCreateOpen(false)} onCreado={creado} />
        <VentanaProyecto proyecto={abierto} que={ventana?.que ?? null} onCambiar={(que) => abierto && setVentana({ que, id: abierto.id })} onCerrar={() => setVentana(null)}
          onGuardado={guardado} catalogos={{ areas, tipos: projectTypes, servicios: services, productos: products }}
          permisos={{ esAdmin: isAdmin, gestiona: abierto ? gestiona(abierto) : false }}
          datos={{
            cliente: abierto ? nombreCliente(abierto) : "", etiqueta: (que) => (abierto ? etiqueta(abierto, que) : undefined),
            equipo: !isAdmin || !abierto ? null : teamQuery.isSuccess
              ? (membersByProject.get(abierto.id) ?? []).map(memberLabel).join(", ") || "Sin asignar" : <TeamReadNotice query={teamQuery} />,
          }} />
      </div>
    </section>
  );
}
