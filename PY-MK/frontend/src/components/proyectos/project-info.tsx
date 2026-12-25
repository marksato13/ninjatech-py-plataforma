"use client";

import { useMemo, useState } from "react";
import { Pencil } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { AsignarCliente } from "@/components/dashboard/asignar-cliente";
import { Modal } from "@/components/ui/modal";
import {
  type AreaItem, type DashboardClient, getAreas, getClients, getProducts, getProjectTypes, getServices,
  type ProductItem, type ProjectItem, type ProjectTypeItem, type ServiceItem,
} from "@/lib/api";
import { QK } from "@/lib/query-keys";

import { EditarProyecto } from "./editar-proyecto";

function nombreDe(mapa: Map<number, string>, id: number | null | undefined, fallo: boolean, vacio: string) {
  if (!id) return vacio;
  return mapa.get(id) ?? (fallo ? "No se pudo cargar" : `#${id}`);
}

export function fechaDia(valor?: string | null) {
  if (!valor) return "—";
  return valor.slice(0, 10).split("-").reverse().join("/");
}

/** Datos generales del proyecto, con su edición y la asignación de cliente. */
export function ProjectInfo({ project, canEdit }: { project: ProjectItem; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [editMode, setEditMode] = useState(false);

  const { data: clients = [], isError: clientsError } = useQuery<DashboardClient[]>({
    queryKey: QK.clients(),
    queryFn: () => getClients(),
  });

  const { data: areas = [], isError: areasError } = useQuery<AreaItem[]>({
    queryKey: QK.areas(),
    queryFn: () => getAreas(),
  });

  const { data: projectTypes = [], isError: projectTypesError } = useQuery<ProjectTypeItem[]>({
    queryKey: QK.projectTypes(),
    queryFn: () => getProjectTypes(),
  });

  const { data: services = [], isError: servicesError } = useQuery<ServiceItem[]>({
    queryKey: QK.services(),
    queryFn: () => getServices(),
  });

  const { data: products = [], isError: productsError } = useQuery<ProductItem[]>({
    queryKey: QK.products(),
    queryFn: () => getProducts(),
  });

  const clientMap = useMemo(() => new Map(clients.map((item) => [item.id, item.company_name])), [clients]);
  const areaMap = useMemo(() => new Map(areas.map((item) => [item.id, item.name])), [areas]);
  const typeMap = useMemo(() => new Map(projectTypes.map((item) => [item.id, item.name])), [projectTypes]);
  const serviceMap = useMemo(() => new Map(services.map((item) => [item.id, item.title])), [services]);
  const productMap = useMemo(() => new Map(products.map((item) => [item.id, item.name])), [products]);

  return (
    <>
      <Modal isOpen={editMode} title={`Editar ${project.name}`} onClose={() => setEditMode(false)}>
        <EditarProyecto
          proyecto={project}
          areas={areas}
          tipos={projectTypes}
          servicios={services}
          productos={products}
          onGuardado={(nuevo) => {
            queryClient.setQueryData(QK.project(project.id), nuevo);
            void queryClient.invalidateQueries({ queryKey: QK.projects() });
            setEditMode(false);
          }}
          onCancelar={() => setEditMode(false)}
        />
      </Modal>
      <article className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Proyecto</p>
            <h3>Información general</h3>
          </div>
          {canEdit && (
            <div className="panel-actions">
              <button className="button button-ghost" type="button" onClick={() => setEditMode(true)}>
                <Pencil size={16} aria-hidden="true" /> Editar
              </button>
            </div>
          )}
        </div>
        {!project.client_id && canEdit ? (
          <AsignarCliente
            projectId={project.id}
            clients={clients}
            error={clientsError}
            onAssigned={(actualizado) => queryClient.setQueryData(QK.project(project.id), actualizado)}
          />
        ) : null}
        <div className="card-meta">
          <div>
            <span className="card-label">Cliente</span>
            <span>{project.client_id && !clientsError ? clientMap.get(project.client_id) ?? "Cliente de otra línea" : nombreDe(clientMap, project.client_id, clientsError, "Sin cliente")}</span>
          </div>
          <div>
            <span className="card-label">Tipo</span>
            <span>{nombreDe(typeMap, project.project_type_id, projectTypesError, "Sin tipo")}</span>
          </div>
          <div>
            <span className="card-label">Área</span>
            <span>{nombreDe(areaMap, project.area_id, areasError, "Sin área")}</span>
          </div>
          <div>
            <span className="card-label">Servicio</span>
            <span>{nombreDe(serviceMap, project.service_id, servicesError, "Sin servicio")}</span>
          </div>
          <div>
            <span className="card-label">Producto</span>
            <span>{nombreDe(productMap, project.product_id, productsError, "Sin producto")}</span>
          </div>
          <div>
            <span className="card-label">Presupuesto</span>
            <span>{project.budget_label || "Sin definir"}</span>
          </div>
          <div>
            <span className="card-label">Inicio</span>
            <span>{fechaDia(project.start_date)}</span>
          </div>
          <div>
            <span className="card-label">Fin</span>
            <span>{fechaDia(project.end_date)}</span>
          </div>
          <div>
            <span className="card-label">Actualizado</span>
            <span>{fechaDia(project.updated_at)}</span>
          </div>
        </div>
        {project.description ? (
          <p className="card-subtitle">{project.description}</p>
        ) : (
          <p className="card-subtitle">Sin descripción</p>
        )}
      </article>
    </>
  );
}
