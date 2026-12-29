"use client";

import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Inbox, Layers, Pencil, UserRoundCheck } from "lucide-react";
import { useCommercialAccess } from "@/components/commercial/access";
import { ChipLinea } from "@/components/dashboard/chip-linea";
import { HomepageManager } from "@/components/dashboard/homepage-manager";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/query-state";
import { ServiceCard } from "@/components/ui/service-card";
import { Skeleton } from "@/components/ui/skeleton";
import { deleteService, getAreas, getOpenRevisions, type ServiceItem } from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { lineaDeArea, mapaDeAreas } from "@/lib/lineas";
import { visibleEnModo, type Modo } from "@/lib/modo";
import { QK } from "@/lib/query-keys";
import { ServiceCapabilitiesEditor } from "./capacidades";
import { motivo, perdida } from "./datos";

export type Filtros = { query: string; publication: string };

export function CatalogoServicios({ catalog, mode, filtros, onFiltros, counts, asignar, onEdit, onRequests }: {
  catalog: UseQueryResult<ServiceItem[]>; mode: Modo; filtros: Filtros; onFiltros: (filtros: Filtros) => void;
  counts?: Map<number, number>; asignar: (id: number) => ReactNode; onEdit: (id: number) => void; onRequests: (id: number) => void;
}) {
  const { canRead, canWrite, viewer } = useCommercialAccess();
  const canManage = canWrite("services");
  const isSuperAdmin = canManage && viewer.role === "super_admin";
  const canSeeCapabilities = canRead("services") && (viewer.role === "admin" || viewer.role === "super_admin");
  const [capabilityService, setCapabilityService] = useState<ServiceItem | null>(null);
  const queryClient = useQueryClient();
  const pending = useQuery({ queryKey: QK.openRevisions(), queryFn: getOpenRevisions, enabled: canManage });
  const areas = useQuery({ queryKey: QK.areas(), queryFn: getAreas });
  const { query, publication } = filtros;
  const setQuery = (value: string) => onFiltros({ query: value, publication });
  const setPublication = (value: string) => onFiltros({ query, publication: value });
  const scoped = mode !== "todo";

  const services = catalog.data ?? [];
  const areaMap = mapaDeAreas(areas.data);
  const pendingStatus = new Map(canManage ? pending.data?.map((r) => [r.service_id, r.status]) : []);
  const toApprove = services.filter((s) => pendingStatus.get(s.id) === "submitted").length;
  const search = query.trim().toLocaleLowerCase("es");
  const listed = services.filter((s) => visibleEnModo(lineaDeArea(s.area_id, areaMap), mode)
    && (publication === "all" || (publication === "pending" ? pendingStatus.has(s.id) : publication === "active" ? s.active : publication === "inactive" ? !s.active : (s.readiness ?? (s.active ? "available" : "paused")) === publication))
    && (!search || [s.title, s.category, s.summary, s.training_goal, ...(s.tools ?? [])].some((v) => v?.toLocaleLowerCase("es").includes(search))));
  const falla = perdida(catalog) || (scoped && perdida(areas));
  const cargando = !catalog.data || (scoped && !areas.data);
  const recargar = () => { void catalog.refetch(); void areas.refetch(); };

  async function eliminar(service: ServiceItem) {
    if (!isSuperAdmin) return;
    if (!await confirmDelete({ title: `¿Eliminar "${service.title}"?`, text: "Se eliminará del catálogo." })) return;
    try {
      await deleteService(service.id);
      queryClient.setQueryData<ServiceItem[]>(QK.services(), (prev = []) => prev.filter((s) => s.id !== service.id));
      notifySuccess("Servicio eliminado");
      for (const queryKey of [QK.managedHighlights(), QK.highlights(), QK.openRevisions()]) void queryClient.invalidateQueries({ queryKey });
    } catch (err) {
      notifyError("No se pudo eliminar", motivo(err, "Revisa tu conexión y vuelve a intentarlo."));
    }
  }

  return (
    <section aria-label="Catálogo de servicios" className="grid gap-4">
      <div className="filter-bar">
        <label className="form-field">Buscar servicio
          <input type="search" placeholder="Nombre, categoría o resumen" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="form-field">Disponibilidad
          <select value={publication} onChange={(e) => setPublication(e.target.value)}>
            <option value="active">Activos</option><option value="inactive">Inactivos</option>
            <option value="training">En formación</option><option value="pilot">En piloto</option>
            <option value="paused">En pausa</option>
            {canManage && <option value="pending">Con cambios sin publicar</option>}<option value="all">Todos</option>
          </select>
        </label>
      </div>
      {isSuperAdmin && toApprove > 0 && publication !== "pending" && (
        <p role="status">{toApprove === 1 ? "Hay 1 servicio por aprobar." : `Hay ${toApprove} servicios por aprobar.`}{" "}
          <Button variant="link" onClick={() => onFiltros({ query: "", publication: "pending" })}>Revisar</Button></p>
      )}
      {canManage && pending.isError && <p role="alert">No se pudieron cargar los cambios sin publicar.{" "}
        <Button variant="link" onClick={() => void pending.refetch()}>Reintentar</Button></p>}
      {!falla && (catalog.isError || areas.isError) && <ErrorState onRetry={recargar} retrying={catalog.isFetching || areas.isFetching}>
        No se pudo actualizar. Puede que falten cambios recientes.</ErrorState>}
      {falla ? (
        <EmptyState icon={Layers} title="No se pudo cargar el catálogo" action={{ label: "Reintentar", onClick: recargar }} />
      ) : cargando ? <Skeleton label="Cargando catálogo" /> : !listed.length ? (
        <EmptyState icon={Layers} title={services.length ? "Ningún servicio coincide con los filtros" : "Aún no hay servicios"}
          action={services.length ? { label: "Quitar filtros", onClick: () => onFiltros({ query: "", publication: "all" }) } : undefined} />
      ) : (
        <div className="card-grid">
          {listed.map((service) => (
            <ServiceCard key={service.id} service={service}
              provider={<>
                <ChipLinea linea={lineaDeArea(service.area_id, areaMap)} />
                {service.area_id && areaMap.has(service.area_id) && <span className="badge">{areaMap.get(service.area_id)?.name}</span>}
                {!service.active ? <span className="badge">{service.readiness === "training" ? "En formación" : service.readiness === "pilot" ? "En piloto" : service.readiness === "paused" ? "En pausa" : "Inactivo"}</span> : !service.is_public && <span className="badge">Solo interno</span>}
                {pendingStatus.has(service.id) && (pendingStatus.get(service.id) === "submitted"
                  ? <span className="badge badge-pending">Por aprobar</span> : <span className="badge badge-draft">Borrador</span>)}
              </>}
              onDelete={isSuperAdmin ? () => void eliminar(service) : undefined}>
              {asignar(service.id)}
              {service.training_goal && service.readiness === "training" && <p className="muted-small"><strong>Meta</strong> · {service.training_goal}</p>}
              {canSeeCapabilities && <Button variant="secondary" aria-label={`Capacidades de ${service.title}`} onClick={() => setCapabilityService(service)}>
                <UserRoundCheck size={18} aria-hidden="true" /> Capacidades
              </Button>}
              {canManage && <Button variant="secondary" aria-label={`Editar ${service.title}`} onClick={() => onEdit(service.id)}>
                <Pencil size={18} aria-hidden="true" /> Editar
              </Button>}
              <Button variant="secondary" aria-label={`Ver solicitudes de ${service.title}`} onClick={() => onRequests(service.id)}>
                <Inbox size={18} aria-hidden="true" /> Ver solicitudes
                <span className="badge">{counts?.get(service.id) ?? (counts ? 0 : "—")}</span>
              </Button>
            </ServiceCard>
          ))}
        </div>
      )}
      {canSeeCapabilities && capabilityService && <ServiceCapabilitiesEditor key={capabilityService.id}
        service={capabilityService} editable={canManage} onClose={() => setCapabilityService(null)} />}
      {isSuperAdmin && <HomepageManager />}
    </section>
  );
}
