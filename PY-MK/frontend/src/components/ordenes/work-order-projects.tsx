"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, Pencil } from "lucide-react";

import { DeliveryPanel } from "./delivery-panel";
import { Modal } from "@/components/ui/modal";
import { notifySuccess } from "@/lib/alerts";
import { getProjects } from "@/lib/api/projects";
import { changeWorkOrderProjects, getWorkOrderProjects, type WorkOrderProject } from "@/lib/api/work-orders";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { isWorkOrdersForbidden, LoadError, retryWorkOrders } from "./work-order-query-state";
import s from "./ordenes.module.css";

export function WorkOrderProjects({ orderId, clientId, serviceId, portal = false, canEdit = false, delivery = false }: {
  orderId: number; clientId: number; serviceId?: number | null; portal?: boolean; canEdit?: boolean; delivery?: boolean;
}) {
  const [editorOpen, setEditorOpen] = useState(false);
  const projects = useQuery({
    queryKey: QK.workOrderProjects(orderId),
    queryFn: ({ signal }) => getWorkOrderProjects(orderId, signal),
    retry: retryWorkOrders,
  });
  const editable = !portal && canEdit;

  if (isWorkOrdersForbidden(projects.error) || (portal && projects.isSuccess && !projects.data.length)) return null;

  return (
    <section className={`panel ${s.relatedPanel}`}>
      <div className={s.relatedHeading}>
        <h3>Proyectos</h3>
        {editable && (projects.isSuccess || editorOpen) ? (
          <button type="button" className={`button button-secondary ${s.target}`} onClick={() => setEditorOpen(true)}>
            <Pencil size={16} aria-hidden="true" /> Elegir proyectos
          </button>
        ) : null}
      </div>
      {projects.isError ? (
        <LoadError message="No se pudieron cargar los proyectos de la orden." retry={() => projects.refetch()} pending={projects.isFetching} />
      ) : projects.isPending ? <p>Cargando proyectos…</p>
        : projects.data.length ? (
          <ul role="list" className={s.relatedList}>
            {projects.data.map(({ id, name }) => (
              <li key={id}>
                <Link className={s.relatedLink} href={`${portal ? "/portal" : "/dashboard"}/projects/${id}`}>
                  <FolderOpen size={16} aria-hidden="true" /> <span>{name}</span>
                </Link>
                {delivery && !portal && <DeliveryPanel order={orderId} project={id} editable={editable} />}
              </li>
            ))}
          </ul>
        ) : <p>Esta orden aún no tiene proyectos enlazados.</p>}
      {editable && editorOpen && projects.data ? (
        <ProjectPicker orderId={orderId} clientId={clientId} serviceId={delivery ? serviceId : null} linked={projects.data}
          linksFailed={projects.isError} linksFetching={projects.isFetching} retryLinks={() => projects.refetch()}
          onClose={() => setEditorOpen(false)} />
      ) : null}
    </section>
  );
}

const MAX_PROJECTS = 50;

function ProjectServiceHint({ serviceId, projectServiceId }: {
  serviceId?: number | null; projectServiceId?: number | null;
}) {
  if (serviceId == null || projectServiceId == null) return null;
  const match = serviceId === projectServiceId;
  return (
    <small className={match ? s.sameService : s.otherService}>
      {match ? "Mismo servicio que la cotización" : "Otro servicio. Puedes vincularlo para seguimiento, sin expediente de entrega."}
    </small>
  );
}

function ProjectPicker({ orderId, clientId, serviceId, linked, linksFailed, linksFetching, retryLinks, onClose }: {
  orderId: number; clientId: number; serviceId?: number | null; linked: WorkOrderProject[];
  linksFailed: boolean; linksFetching: boolean; retryLinks: () => void; onClose: () => void;
}) {
  const searchId = useId();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [changes, setChanges] = useState(() => new Map<number, boolean>());
  const projects = useQuery({ queryKey: QK.projects(), queryFn: getProjects, refetchOnMount: "always" });
  const options = projects.data?.filter((project) => project.client_id === clientId) ?? [];
  const term = search.trim().toLocaleLowerCase("es");
  const matches = options.length > 8 ? options.filter((project) => project.name.toLocaleLowerCase("es").includes(term)) : options;
  const original = linked.map(({ id }) => id);
  const selected = new Set(original);
  // Solo se aplican cambios a opciones disponibles; los demás enlaces se conservan.
  for (const { id } of options) {
    const checked = changes.get(id);
    if (checked === true) selected.add(id);
    if (checked === false) selected.delete(id);
  }
  const hasChanges = selected.size !== original.length || original.some((id) => !selected.has(id));
  const canSave = !linksFailed && !linksFetching && projects.isSuccess && !projects.isFetching && hasChanges && selected.size <= MAX_PROJECTS;
  const linksKey = QK.workOrderProjects(orderId);
  const save = useMutation({
    mutationFn: (changes: { add: number[]; remove: number[] }) => changeWorkOrderProjects(orderId, changes),
    onSuccess: async (updated, { add, remove }) => {
      await qc.cancelQueries({ queryKey: linksKey, exact: true });
      qc.setQueryData(linksKey, updated);
      const affected = new Set([...add, ...remove, ...updated.map(({ id }) => id)]);
      void Promise.all([
        qc.invalidateQueries({ queryKey: QK.workOrder(orderId), exact: true }),
        qc.invalidateQueries({ queryKey: linksKey, exact: true }),
        ...Array.from(affected, (id) => qc.invalidateQueries({ queryKey: QK.projectWorkOrders(id), exact: true })),
      ]);
      onClose();
      notifySuccess("Proyectos guardados");
    },
    onError: (error) => {
      // Si algo dejó de existir o de verse, se vuelve a cargar antes de otro intento.
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        void qc.invalidateQueries({ queryKey: linksKey, exact: true });
        void projects.refetch();
      }
    },
  });

  function close() {
    if (!save.isPending) onClose();
  }

  return (
    <div className={s.projectPicker}>
      <Modal isOpen title="Elegir proyectos" onClose={close}>
        <form className={s.pickerForm} onSubmit={(event) => {
          event.preventDefault();
          if (!canSave || save.isPending) return;
          save.mutate({
            add: [...selected].filter((id) => !original.includes(id)),
            remove: original.filter((id) => !selected.has(id)),
          });
        }}>
          {projects.isError ? (
            <LoadError message="No se pudo cargar la lista de proyectos del cliente." retry={() => projects.refetch()} pending={projects.isFetching} />
          ) : projects.isPending ? <p>Cargando proyectos del cliente…</p>
            : !options.length ? <p>No hay proyectos del cliente disponibles para elegir.</p> : (
              <>
                {options.length > 8 ? (
                  <div className={s.campo}>
                    <label htmlFor={searchId}>Buscar proyectos</label>
                    <input id={searchId} className={s.projectSearch} type="search" value={search}
                      onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
                      onChange={(event) => setSearch(event.target.value)} />
                  </div>
                ) : null}
                <fieldset className={s.projectOptions}>
                  <legend>Proyectos del cliente</legend>
                  {matches.length ? matches.map(({ id, name, service_id }) => (
                    <label key={id} className={s.projectOption} htmlFor={`${searchId}-${id}`}>
                      <input id={`${searchId}-${id}`} type="checkbox" checked={selected.has(id)} disabled={save.isPending}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setChanges((current) => new Map(current).set(id, checked));
                        }} />
                      <span className={s.projectName}>{name}
                        <ProjectServiceHint serviceId={serviceId} projectServiceId={service_id} />
                      </span>
                    </label>
                  )) : <p role="status">No se encontraron proyectos con esa búsqueda.</p>}
                </fieldset>
              </>
            )}
          {projects.isSuccess && linked.length > options.filter(({ id }) => original.includes(id)).length ? (
            <p>Los proyectos ya enlazados que no aparecen en la lista se conservarán.</p>
          ) : null}
          {linksFailed ? (
            <LoadError message="No se pudieron actualizar los proyectos enlazados." retry={retryLinks} pending={linksFetching} />
          ) : linksFetching ? <p>Actualizando los proyectos enlazados…</p> : null}
          {selected.size > MAX_PROJECTS ? <p role="status">Puedes guardar hasta {MAX_PROJECTS} proyectos.</p> : null}
          {save.isError ? (
            <p className={s.relatedError} role="alert">
              {save.error instanceof ApiError && save.error.status === 422 ? save.error.message : "No se pudieron guardar los proyectos. Intenta de nuevo."}
            </p>
          ) : null}
          {save.isPending ? <p role="status">Guardando proyectos…</p> : null}
          <div className={s.pickerActions}>
            <button className={`button button-ghost ${s.target}`} type="button" disabled={save.isPending} onClick={close}>Cancelar</button>
            <button className={`button button-primary ${s.target}`} type="submit" disabled={!canSave || save.isPending}>Guardar proyectos</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
