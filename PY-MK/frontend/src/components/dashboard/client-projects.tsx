"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ProjectForm } from "@/components/forms/project-form";
import { Modal } from "@/components/ui/modal";
import { getMisMenus, getProjects, type DashboardClient, type ProjectItem } from "@/lib/api";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { getProjectStatusLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { LoadingState } from "@/components/ui/query-state";

const PROJECTS_PATH = "/dashboard/projects";
type Client = Pick<DashboardClient, "id" | "company_name">;

export function ClientProjects({ client, isAdmin }: { client: Client; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const { nivelDeRuta } = useMiAcceso();
  const { data: menus, isError: menusError } = useQuery({
    queryKey: QK.navMe(),
    queryFn: getMisMenus,
    staleTime: 60_000,
  });
  const projectLevel = nivelDeRuta(PROJECTS_PATH);
  const blocked = projectLevel === "none" || menus?.blocked?.some(
    (path) => PROJECTS_PATH === path || PROJECTS_PATH.startsWith(`${path}/`),
  );
  const projects = useQuery({
    queryKey: QK.projects(),
    queryFn: getProjects,
    enabled: !!menus && !blocked,
  });
  const projectsForClient = (projects.data ?? []).filter((project) => project.client_id === client.id);
  const onlySummaries = projects.data?.some((project) => project.status === "");
  const canCreate = !!menus && !blocked && !onlySummaries && isAdmin
    && projectLevel === "write" && nivelDeRuta("/dashboard/clients") === "write";

  function handleCreated(project: ProjectItem) {
    queryClient.setQueryData<ProjectItem[]>(QK.projects(), (current) =>
      current && [...current.filter((item) => item.id !== project.id), project],
    );
    void queryClient.invalidateQueries({ queryKey: QK.projects() });
    setCreateOpen(false);
  }

  return (
    <article className="panel min-w-0">
      <div className="panel-head">
        <h3>Proyectos del cliente</h3>
        {canCreate && (
          <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>
            Nuevo proyecto
          </button>
        )}
      </div>
      {blocked || onlySummaries ? (
        <p className="empty-state">El listado de proyectos del cliente no está disponible con tu acceso actual.</p>
      ) : menusError || projects.isError ? (
        <p className="form-error" role="alert">No se pudieron cargar los proyectos del cliente.</p>
      ) : !menus || projects.isPending ? (
        <LoadingState>Cargando proyectos…</LoadingState>
      ) : projectsForClient.length === 0 ? (
        <p className="empty-state">Este cliente todavía no tiene proyectos vinculados.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {projectsForClient.map((project) => (
            <li key={project.id} className="table-row items-center !grid-cols-[minmax(0,1fr)_auto]">
              <Link className="min-w-0 [overflow-wrap:anywhere]" href={`${PROJECTS_PATH}/${project.id}`}>
                {project.name}
              </Link>
              <span className={`badge ${getStatusBadgeClass(project.status)}`}>{getProjectStatusLabel(project.status)}</span>
            </li>
          ))}
        </ul>
      )}
      <Modal isOpen={canCreate && createOpen} title="Nuevo proyecto" onClose={() => setCreateOpen(false)}>
        <ProjectForm client={client} onCreated={handleCreated} />
      </Modal>
    </article>
  );
}
