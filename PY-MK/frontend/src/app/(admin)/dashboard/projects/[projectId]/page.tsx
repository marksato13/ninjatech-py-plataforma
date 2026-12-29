"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Handshake, Inbox } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

import { getProject, getProjectMembers, type ProjectItem, type ProjectMemberItem } from "@/lib/api";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { getProjectStatusLabel } from "@/lib/labels";
import { ProjectDocuments } from "@/components/proyectos/project-documents";
import { ProjectInfo } from "@/components/proyectos/project-info";
import { ProjectMembers } from "@/components/proyectos/project-members";
import { ProjectRecommendations } from "@/components/proyectos/project-recommendations";
import { ProjectSkills } from "@/components/proyectos/project-skills";
import { ProyectosRelacionados } from "@/components/proyectos/proyectos-relacionados";
import { RelacionesProyecto } from "@/components/proyectos/relaciones";
import { RepositoriosProyecto } from "@/components/proyectos/repositorios";
import { PlanProyecto } from "@/components/proyectos/plan";
import { Evidencias } from "@/components/proyectos/evidencias";
import { ProjectWorkOrders } from "@/components/ordenes/project-work-orders";
import { WorkWindowsBoard } from "@/components/work-windows/work-windows-board";
import { PruebasAceptacion } from "@/components/uat/pruebas-aceptacion";
import { Requisitos } from "@/components/requisitos/requisitos";
import { HorasDelProyecto } from "@/components/horas/horas-del-proyecto";
import { QK } from "@/lib/query-keys";

type TabKey = "info" | "plan" | "evidence" | "repositories" | "requirements" | "members" | "docs" | "skills" | "recommendations" | "windows" | "acceptance" | "hours";

const tabs: { key: TabKey; label: string }[] = [
  { key: "info", label: "Información" },
  { key: "plan", label: "Plan" },
  { key: "evidence", label: "Evidencias" },
  { key: "repositories", label: "Repositorios" },
  { key: "requirements", label: "Requisitos" },
  { key: "members", label: "Miembros" },
  { key: "docs", label: "Documentos" },
  { key: "skills", label: "Habilidades" },
  { key: "recommendations", label: "Recomendaciones" },
  { key: "windows", label: "Ventanas" },
  { key: "acceptance", label: "Aceptación" },
  { key: "hours", label: "Horas" },
];

/** Sus datos los sirve la API solo a administración. */
const SOLO_ADMIN = new Set<TabKey>(["skills", "recommendations", "hours"]);

export default function ProjectDetailPage() {
  return (
    <Suspense fallback={<div className="state-panel" role="status">Cargando proyecto…</div>}>
      <ProjectDetail />
    </Suspense>
  );
}

function ProjectDetail() {
  const params = useParams();
  const projectId = Number(params?.projectId);
  const tab = useSearchParams().get("tab");
  const requestedTab = tab === "requirements" || tab === "docs" ? tab : "info";
  const { nivelDeRuta } = useMiAcceso();
  const [tabSelection, setTabSelection] = useState<{ requestedTab: TabKey; tab: TabKey } | null>(null);
  const activeTab = tabSelection?.requestedTab === requestedTab ? tabSelection.tab : requestedTab;

  const { data: project, isLoading, error } = useQuery<ProjectItem>({
    queryKey: QK.project(projectId),
    queryFn: () => getProject(projectId),
    enabled: !!projectId,
  });

  const user = getStoredUser();
  const isAdmin = isAdminRole(user?.role ?? "");
  const canSeeTeamTabs = isAdmin || user?.role === "collaborator";
  const projectAccess = nivelDeRuta(`/dashboard/projects/${projectId}`);
  const canOpenInbox = canSeeTeamTabs && (projectAccess === "read" || projectAccess === "write");
  const canReadTeam = isAdmin && canOpenInbox && !!project && !error;
  const canManageTeam = canReadTeam && projectAccess === "write" && project.can_manage_team === true;
  const teamQuery = useQuery<ProjectMemberItem[]>({
    queryKey: QK.projectMembers(projectId),
    queryFn: () => getProjectMembers(projectId),
    enabled: !!projectId && canOpenInbox && !!project && !error,
  });

  if (isLoading) return <div className="state-panel" role="status">Cargando proyecto…</div>;
  if (error || !project) {
    return <div className="state-panel state-error" role="alert">{error ? error.message || "No se pudo cargar el proyecto" : "Proyecto no encontrado"}</div>;
  }

  const members = teamQuery.isSuccess ? teamQuery.data : [];
  const canEdit = isAdmin && projectAccess === "write";
  const canManageAlliances = canManageTeam;
  const centerPath = `/dashboard/projects/${project.id}/centro`;
  const canUploadDocs = projectAccess === "write" && (isAdmin ||
    (user?.role === "collaborator" && members.some((member) => member.user_id === user.id && member.can_publish_docs)));

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <p className="eyebrow flex flex-wrap items-center gap-2">
            Proyecto
            <span className={`badge ${getStatusBadgeClass(project.status)}`}>{getProjectStatusLabel(project.status)}</span>
          </p>
          <h2>{project.name}</h2>
        </div>
        <nav aria-label="Accesos del proyecto" className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <Link className={`button button-primary max-sm:!px-2 ${canOpenInbox && !canManageAlliances ? "col-span-2" : ""}`} href={centerPath}>
            Centro de mando
          </Link>
          {canManageAlliances && (
            <Link className="button button-secondary" href={`${centerPath}?seccion=alianzas`}>
              <Handshake size={18} aria-hidden="true" /> Alianzas
            </Link>
          )}
          {canOpenInbox && (
            <Link className="button button-secondary" href={`${centerPath}?seccion=inbox`}>
              <Inbox size={18} aria-hidden="true" /> Inbox
            </Link>
          )}
          <Link className="button button-ghost" href="/dashboard/projects">
            Volver
          </Link>
        </nav>
      </div>

      <div className="tab-list">
        {tabs.filter((tab) => tab.key === "members" ? canReadTeam
          : SOLO_ADMIN.has(tab.key) ? isAdmin
          : (tab.key !== "plan" && tab.key !== "evidence") || canSeeTeamTabs).map((tab) => (
          <button
            key={tab.key}
            className={`tab min-h-11 ${activeTab === tab.key ? "tab-active" : ""}`}
            type="button"
            aria-pressed={activeTab === tab.key}
            onClick={() => setTabSelection({ requestedTab, tab: tab.key })}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "info" ? <ProjectInfo project={project} canEdit={canEdit} /> : null}
      {activeTab === "info" ? <ProjectWorkOrders projectId={projectId} /> : null}
      {activeTab === "info" && isAdmin ? (
        <>
          <RelacionesProyecto projectId={projectId} />
          <ProyectosRelacionados projectId={projectId} />
        </>
      ) : null}
      {activeTab === "repositories" ? <RepositoriosProyecto projectId={projectId} /> : null}
      {activeTab === "plan" && canSeeTeamTabs && user && (
        <PlanProyecto key={projectId} projectId={projectId} serviceId={project.service_id ?? null} userId={user.id} admin={isAdmin} />
      )}
      {activeTab === "evidence" && canSeeTeamTabs && <Evidencias key={projectId} projectId={projectId} modo="equipo" />}
      {activeTab === "members" && canReadTeam ? <ProjectMembers project={project} teamQuery={teamQuery} canManageTeam={canManageTeam} /> : null}
      {activeTab === "docs" ? <ProjectDocuments projectId={projectId} canUploadDocs={canUploadDocs} /> : null}
      {activeTab === "skills" && isAdmin ? <ProjectSkills projectId={projectId} canEdit={canEdit} /> : null}
      {activeTab === "windows" ? <WorkWindowsBoard mode="staff" projectId={projectId} /> : null}
      {activeTab === "requirements" ? <Requisitos projectId={projectId} modo="equipo" /> : null}
      {activeTab === "acceptance" ? <PruebasAceptacion projectId={projectId} modo="equipo" /> : null}
      {activeTab === "hours" && isAdmin ? <HorasDelProyecto projectId={projectId} /> : null}
      {activeTab === "recommendations" && isAdmin ? <ProjectRecommendations projectId={projectId} canEdit={canEdit} /> : null}
    </section>
  );
}
