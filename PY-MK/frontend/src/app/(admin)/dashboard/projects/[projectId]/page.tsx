"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Handshake, Inbox, Medal, Pencil, UserRound, Users } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  AreaItem,
  createProjectMember,
  createProjectRequirement,
  DashboardClient,
  getAreas,
  getClients,
  getProducts,
  getProject,
  getProjectMembers,
  getProjectRecommendations,
  getProjectRequirements,
  getProjectTypes,
  getProjectDocs,
  getServices,
  getSkills,
  getUsers,
  ProductItem,
  ProjectDocItem,
  ProjectItem,
  ProjectMemberItem,
  ProjectRecommendationItem,
  ProjectRequirementItem,
  ProjectTypeItem,
  ServiceItem,
  SkillItem,
  DashboardUser,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { getDocStatusLabel, getProjectStatusLabel } from "@/lib/labels";
import { Modal } from "@/components/ui/modal";
import { ProyectosRelacionados } from "@/components/proyectos/proyectos-relacionados";
import { EditarProyecto } from "@/components/proyectos/editar-proyecto";
import { EquipoProyecto } from "@/components/proyectos/equipo-proyecto";
import { availableUsers, memberLabel, refreshProjectTeam, TeamReadNotice } from "@/components/proyectos/project-team";
import { RelacionesProyecto } from "@/components/proyectos/relaciones";
import { RepositoriosProyecto } from "@/components/proyectos/repositorios";
import { PlanProyecto } from "@/components/proyectos/plan";
import { Evidencias } from "@/components/proyectos/evidencias";
import { ProjectWorkOrders } from "@/components/ordenes/project-work-orders";
import { PrepararDocumento } from "@/components/docs/preparar-documento";
import { ControlDocumento } from "@/components/docs/control-documento";
import { WorkWindowsBoard } from "@/components/work-windows/work-windows-board";
import { AsignarCliente } from "@/components/dashboard/asignar-cliente";
import { PruebasAceptacion } from "@/components/uat/pruebas-aceptacion";
import { Requisitos } from "@/components/requisitos/requisitos";
import { QK } from "@/lib/query-keys";

type TabKey = "info" | "plan" | "evidence" | "repositories" | "requirements" | "members" | "docs" | "skills" | "recommendations" | "windows" | "acceptance";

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
];

/** Sus datos los sirve la API solo a administración. */
const SOLO_ADMIN = new Set<TabKey>(["skills", "recommendations"]);

const ASSIGNMENT_LABEL: Record<string, string> = { manual: "Manual", suggested: "Sugerida", auto: "Automática" };

function nombreDe(mapa: Map<number, string>, id: number | null | undefined, fallo: boolean, vacio: string) {
  if (!id) return vacio;
  return mapa.get(id) ?? (fallo ? "No se pudo cargar" : `#${id}`);
}

function fecha(valor?: string | null) {
  if (!valor) return "—";
  return valor.slice(0, 10).split("-").reverse().join("/");
}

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
  const requestedTab = useSearchParams().get("tab") === "requirements" ? "requirements" : "info";
  const queryClient = useQueryClient();
  const { nivelDeRuta } = useMiAcceso();
  const [tabSelection, setTabSelection] = useState<{ requestedTab: TabKey; tab: TabKey } | null>(null);
  const activeTab = tabSelection?.requestedTab === requestedTab ? tabSelection.tab : requestedTab;
  const [editMode, setEditMode] = useState(false);
  const [equipoAbierto, setEquipoAbierto] = useState(false);

  // Local override state for inline mutations
  const [localProject, setLocalProject] = useState<ProjectItem | null>(null);
  const [memberOpen, setMemberOpen] = useState(false);
  const [localRequirements, setLocalRequirements] = useState<ProjectRequirementItem[] | null>(null);
  const [localRecommendations, setLocalRecommendations] = useState<ProjectRecommendationItem[] | null>(null);

  const { data: projectData, isLoading: projectLoading, error: projectError } = useQuery<ProjectItem>({
    queryKey: QK.project(projectId),
    queryFn: () => getProject(projectId),
    enabled: !!projectId,
  });

  const user = getStoredUser();
  const isAdmin = isAdminRole(user?.role ?? "");
  const canSeeTeamTabs = isAdmin || user?.role === "collaborator";
  const projectAccess = nivelDeRuta(`/dashboard/projects/${projectId}`);
  const canOpenInbox = canSeeTeamTabs && (projectAccess === "read" || projectAccess === "write");
  const canReadTeam = isAdmin && canOpenInbox && !!projectData && !projectError;
  const canManageTeam = canReadTeam && projectAccess === "write" && projectData.can_manage_team === true;
  const teamQuery = useQuery<ProjectMemberItem[]>({
    queryKey: QK.projectMembers(projectId),
    queryFn: () => getProjectMembers(projectId),
    enabled: !!projectId && canOpenInbox && !!projectData && !projectError,
  });

  const { data: requirementsData = [], isError: requirementsError } = useQuery<ProjectRequirementItem[]>({
    queryKey: ["project-requirements", projectId],
    queryFn: () => getProjectRequirements(projectId),
    enabled: !!projectId && isAdmin,
  });

  const { data: recommendationsData = [], isError: recommendationsError } = useQuery<ProjectRecommendationItem[]>({
    queryKey: ["project-recommendations", projectId],
    queryFn: () => getProjectRecommendations(projectId),
    enabled: !!projectId && isAdmin,
  });

  const { data: docs = [], isError: docsError } = useQuery<ProjectDocItem[]>({
    queryKey: QK.projectDocs({ project_id: projectId }),
    queryFn: () => getProjectDocs({ project_id: projectId }),
    enabled: !!projectId,
  });

  const { data: clients = [], isError: clientsError } = useQuery<DashboardClient[]>({
    queryKey: QK.clients(),
    queryFn: () => getClients(),
    enabled: !!projectId,
  });

  const { data: areas = [], isError: areasError } = useQuery<AreaItem[]>({
    queryKey: QK.areas(),
    queryFn: () => getAreas(),
    enabled: !!projectId,
  });

  const { data: projectTypes = [], isError: projectTypesError } = useQuery<ProjectTypeItem[]>({
    queryKey: QK.projectTypes(),
    queryFn: () => getProjectTypes(),
    enabled: !!projectId,
  });

  const { data: services = [], isError: servicesError } = useQuery<ServiceItem[]>({
    queryKey: QK.services(),
    queryFn: () => getServices(),
    enabled: !!projectId,
  });

  const { data: products = [], isError: productsError } = useQuery<ProductItem[]>({
    queryKey: QK.products(),
    queryFn: () => getProducts(),
    enabled: !!projectId,
  });

  const { data: skills = [], isError: skillsError } = useQuery<SkillItem[]>({
    queryKey: QK.skills(),
    queryFn: () => getSkills(),
    enabled: !!projectId,
  });

  const peopleQuery = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
    enabled: canManageTeam && memberOpen && teamQuery.isSuccess,
  });

  const project = localProject ?? projectData ?? null;
  const members = teamQuery.isSuccess ? teamQuery.data : [];
  const requirements = localRequirements ?? requirementsData;
  const recommendations = localRecommendations ?? recommendationsData;
  const highestRecommendationScore = recommendations.reduce(
    (highest, rec) => Math.max(highest, rec.score),
    -Infinity,
  );

  const setProject = setLocalProject;
  const setRequirements = (updater: ProjectRequirementItem[] | ((prev: ProjectRequirementItem[]) => ProjectRequirementItem[])) => {
    setLocalRequirements((prev) => typeof updater === "function" ? updater(prev ?? requirementsData) : updater);
  };
  const setRecommendations = (updater: ProjectRecommendationItem[] | ((prev: ProjectRecommendationItem[]) => ProjectRecommendationItem[])) => {
    setLocalRecommendations((prev) => typeof updater === "function" ? updater(prev ?? recommendationsData) : updater);
  };

  const loading = projectLoading;
  const error = projectError ? (projectError instanceof Error ? projectError.message : "No se pudo cargar el proyecto") : "";

  const [requirementOpen, setRequirementOpen] = useState(false);
  const [memberUserId, setMemberUserId] = useState("");
  const [memberRole, setMemberRole] = useState("");
  const [memberAllocation, setMemberAllocation] = useState("");
  const [memberRequired, setMemberRequired] = useState(false);
  const [memberPublishing, setMemberPublishing] = useState(false);
  const [requirementSkillId, setRequirementSkillId] = useState("");
  const [requirementLevel, setRequirementLevel] = useState("");
  const [requirementRequired, setRequirementRequired] = useState(true);
  const [savingMember, setSavingMember] = useState(false);
  const [savingRequirement, setSavingRequirement] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const clientMap = useMemo(() => new Map(clients.map((item) => [item.id, item.company_name])), [clients]);
  const areaMap = useMemo(() => new Map(areas.map((item) => [item.id, item.name])), [areas]);
  const typeMap = useMemo(() => new Map(projectTypes.map((item) => [item.id, item.name])), [projectTypes]);
  const serviceMap = useMemo(() => new Map(services.map((item) => [item.id, item.title])), [services]);
  const productMap = useMemo(() => new Map(products.map((item) => [item.id, item.name])), [products]);
  const skillMap = useMemo(() => new Map(skills.map((item) => [item.id, item.name])), [skills]);

  const collaboratorOptions = canManageTeam && memberOpen && teamQuery.isSuccess && peopleQuery.isSuccess
    ? availableUsers(peopleQuery.data, members) : [];
  const canAssign = !savingMember && collaboratorOptions.some((person) => String(person.id) === memberUserId);

  async function handleAddMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAssign) return;
    const parsedUserId = Number(memberUserId);
    setSavingMember(true);
    try {
      await createProjectMember({
        project_id: projectId,
        user_id: parsedUserId,
        role_in_project: memberRole || null,
        allocation_percentage: memberAllocation ? Number(memberAllocation) : null,
        can_publish_docs: memberPublishing,
        assignment_type: "manual",
        is_required: memberRequired,
      });
      await refreshProjectTeam(queryClient, projectId);
      setMemberOpen(false);
      setMemberUserId("");
      setMemberRole("");
      setMemberAllocation("");
      setMemberRequired(false);
      setMemberPublishing(false);
      notifySuccess("Miembro asignado");
    } catch (err) {
      notifyError("No se pudo asignar", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingMember(false);
    }
  }

  async function handleAddRequirement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedSkillId = Number(requirementSkillId);
    if (!parsedSkillId) {
      notifyError("Selecciona una habilidad");
      return;
    }
    setSavingRequirement(true);
    try {
      const created = await createProjectRequirement({
        project_id: projectId,
        skill_id: parsedSkillId,
        level: requirementLevel || null,
        is_required: requirementRequired,
      });
      setRequirements((current) => [...current, created]);
      setRequirementOpen(false);
      setRequirementSkillId("");
      setRequirementLevel("");
      setRequirementRequired(true);
      notifySuccess("Requerimiento agregado");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingRequirement(false);
    }
  }

  async function refreshRecommendations() {
    setRefreshing(true);
    try {
      const refreshed = await getProjectRecommendations(projectId, true);
      setRecommendations(refreshed);
      notifySuccess("Recomendaciones actualizadas");
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setRefreshing(false);
    }
  }

  function parseReason(reason?: string | null) {
    if (!reason) return null;
    try {
      return JSON.parse(reason) as { matches?: { skill_id: number; score: number }[] };
    } catch {
      return null;
    }
  }

  if (loading) {
    return <div className="state-panel">Cargando proyecto...</div>;
  }

  if (error || !project) {
    return <div className="state-panel state-error" role="alert">{error || "Proyecto no encontrado"}</div>;
  }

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

      <Modal isOpen={editMode} title={`Editar ${project.name}`} onClose={() => setEditMode(false)}>
        <EditarProyecto
          proyecto={project}
          areas={areas}
          tipos={projectTypes}
          servicios={services}
          productos={products}
          onGuardado={(nuevo) => {
            setProject(nuevo);
            queryClient.invalidateQueries({ queryKey: QK.projects() });
            setEditMode(false);
          }}
          onCancelar={() => setEditMode(false)}
        />
      </Modal>
      <Modal isOpen={canManageTeam && equipoAbierto} title={`Equipo de ${project.name}`} onClose={() => setEquipoAbierto(false)}>
        <EquipoProyecto proyectoId={project.id} canManageTeam={canManageTeam} />
      </Modal>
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

      {activeTab === "info" ? (
        <article className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Proyecto</p>
              <h3>Información general</h3>
            </div>
            {isAdmin && projectAccess === "write" && (
              <div className="panel-actions">
                <button className="button button-ghost" type="button" onClick={() => setEditMode(true)}>
                  <Pencil size={16} aria-hidden="true" /> Editar
                </button>
              </div>
            )}
          </div>
          {!project.client_id && isAdminRole(getStoredUser()?.role ?? "") ? (
            <AsignarCliente
              projectId={project.id}
              clients={clients}
              error={clientsError}
              onAssigned={(actualizado) => {
                setProject(actualizado);
                queryClient.setQueryData(QK.project(projectId), actualizado);
              }}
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
              <span>{fecha(project.start_date)}</span>
            </div>
            <div>
              <span className="card-label">Fin</span>
              <span>{fecha(project.end_date)}</span>
            </div>
            <div>
              <span className="card-label">Actualizado</span>
              <span>{fecha(project.updated_at)}</span>
            </div>
          </div>
          {project.description ? (
            <p className="card-subtitle">{project.description}</p>
          ) : (
            <p className="card-subtitle">Sin descripción</p>
          )}
        </article>
      ) : null}

      {activeTab === "info" ? <ProjectWorkOrders projectId={projectId} /> : null}
      {activeTab === "info" && isAdminRole(getStoredUser()?.role ?? "") ? (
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
      {activeTab === "members" && canReadTeam ? (
        <article className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Equipo</p>
              <h3>Miembros asignados</h3>
            </div>
            {canManageTeam && teamQuery.isSuccess && <div className="panel-actions">
              <button className="button button-ghost" type="button" onClick={() => setEquipoAbierto(true)}>
                <Users size={16} aria-hidden="true" /> Gestionar equipo
              </button>
              <button className="button button-primary" type="button" onClick={() => setMemberOpen(true)}>
                Asignar miembro
              </button>
            </div>}
          </div>
          {!teamQuery.isSuccess ? (
            <TeamReadNotice query={teamQuery} />
          ) : members.length === 0 ? (
            <div className="empty-state">No hay miembros asignados.</div>
          ) : (
            <div className="table-like">
              <div className="table-row table-head table-row-wide">
                <span>Nombre</span>
                <span>Rol</span>
                <span>Asignación</span>
                <span>Tipo</span>
              </div>
              {members.map((member) => (
                <div className="table-row table-row-wide" key={member.id}>
                  <span>{memberLabel(member)}</span>
                  <span>{member.role_in_project || "Carnalito"}</span>
                  <span>{member.allocation_percentage ? `${member.allocation_percentage}%` : "-"}</span>
                  <span>{ASSIGNMENT_LABEL[member.assignment_type] ?? member.assignment_type}</span>
                </div>
              ))}
            </div>
          )}
        </article>
      ) : null}

      {activeTab === "docs" ? (
        <article className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Documentos</p>
              <h3>Documentos vinculados</h3>
            </div>
          </div>
          {canUploadDocs && !docsError && <PrepararDocumento projectId={projectId} docs={docs} />}
          {docsError ? (
            <p className="form-error" role="alert">No se pudieron cargar los documentos.</p>
          ) : docs.length === 0 ? (
            <div className="empty-state">No hay documentos vinculados.</div>
          ) : (
            <div className="doc-grid">
              {docs.map((doc) => (
                <article className="panel doc-card" key={doc.id}>
                  <div className="doc-card__head">
                    <div>
                      <p className="eyebrow">Documento</p>
                      <h3>{doc.title}</h3>
                    </div>
                    <span className={`badge badge-${doc.status}`}>{getDocStatusLabel(doc.status)}</span>
                  </div>
                  {doc.summary ? <p className="doc-summary">{doc.summary}</p> : null}
                  {doc.github_url ? (
                    <a className="link-inline" href={doc.github_url} target="_blank" rel="noreferrer">
                      Ver en GitHub
                    </a>
                  ) : null}
                  <ControlDocumento key={doc.version} doc={doc} canUpload={canUploadDocs} onCambio={(updated) => {
                    const queryKey = QK.projectDocs({ project_id: projectId });
                    if (updated) {
                      queryClient.setQueryData<ProjectDocItem[]>(queryKey, (previous) =>
                        previous?.map((item) => item.id === updated.id ? updated : item));
                    }
                    void queryClient.invalidateQueries({ queryKey });
                    void queryClient.invalidateQueries({ queryKey: ["portal-documents"] });
                  }} />
                </article>
              ))}
            </div>
          )}
        </article>
      ) : null}

      {activeTab === "skills" && isAdmin ? (
        <article className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Habilidades</p>
              <h3>Requerimientos del proyecto</h3>
            </div>
            <div className="panel-actions">
              <button className="button button-primary" type="button" onClick={() => setRequirementOpen(true)}>
                Agregar habilidad
              </button>
            </div>
          </div>
          {requirementsError && !localRequirements ? (
            <p className="form-error" role="alert">No se pudieron cargar los requerimientos.</p>
          ) : requirements.length === 0 ? (
            <div className="empty-state">No hay requerimientos definidos.</div>
          ) : (
            <div className="table-like">
              <div className="table-row table-head table-row-wide">
                <span>Habilidad</span>
                <span>Nivel</span>
                <span>Requerido</span>
                <span>Creado</span>
              </div>
              {requirements.map((req) => (
                <div className="table-row table-row-wide" key={req.id}>
                  <span>{req.skill_name || skillMap.get(req.skill_id) || `Habilidad #${req.skill_id}`}</span>
                  <span>{req.level || "-"}</span>
                  <span>{req.is_required ? "Sí" : "No"}</span>
                  <span>{fecha(req.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </article>
      ) : null}

      {activeTab === "windows" ? <WorkWindowsBoard mode="staff" projectId={projectId} /> : null}

      {activeTab === "requirements" ? <Requisitos projectId={projectId} modo="equipo" /> : null}

      {activeTab === "acceptance" ? <PruebasAceptacion projectId={projectId} modo="equipo" /> : null}

      {activeTab === "recommendations" && isAdmin ? (
        <article className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Recomendaciones</p>
              <h3>Carnalitos sugeridos</h3>
            </div>
            <div className="panel-actions">
              <button className="button button-secondary" type="button" onClick={refreshRecommendations} disabled={refreshing}>
                {refreshing ? "Calculando..." : "Recalcular"}
              </button>
            </div>
          </div>
          {recommendationsError && !localRecommendations ? (
            <p className="form-error" role="alert">No se pudieron cargar las recomendaciones.</p>
          ) : recommendations.length === 0 ? (
            <div className="empty-state">No hay recomendaciones disponibles.</div>
          ) : (
            <div className="card-grid">
              {recommendations.map((rec) => {
                const reason = parseReason(rec.reason_json);
                const matchCount = reason?.matches?.length ?? 0;
                const isHighestScore = rec.score === highestRecommendationScore;
                const RecommendationIcon = isHighestScore ? Medal : UserRound;
                return (
                  <article className="card" key={rec.id}>
                    <div className="card-header">
                      <div className="card-title">
                        <strong>{rec.user_name || rec.user_email || `#${rec.user_id}`}</strong>
                        <span className="card-subtitle inline-flex items-center gap-1">
                          <RecommendationIcon size={16} aria-hidden="true" className="flex-none" />
                          {isHighestScore ? "Mayor puntuación" : "Puntuación"} {rec.score.toFixed(2)}
                        </span>
                      </div>
                      <span className="badge badge-approved">{!rec.status || rec.status === "suggested" ? "Sugerido" : rec.status}</span>
                    </div>
                    <p className="card-subtitle">Coincidencias: {matchCount}</p>
                  </article>
                );
              })}
            </div>
          )}
        </article>
      ) : null}

      <Modal isOpen={canManageTeam && memberOpen} title="Asignar miembro" onClose={() => setMemberOpen(false)}>
        {!teamQuery.isSuccess ? <TeamReadNotice query={teamQuery} />
          : !peopleQuery.isSuccess ? <TeamReadNotice query={peopleQuery} resource="las personas" />
          : !collaboratorOptions.length ? <p className="muted-small">No hay más personas disponibles para asignar.</p>
          : <form className="entity-form" onSubmit={handleAddMember}>
          <select aria-label="Carnalito" value={memberUserId} onChange={(event) => setMemberUserId(event.target.value)} required>
            <option value="">Selecciona un carnalito</option>
            {collaboratorOptions.map((user) => (
              <option key={user.id} value={user.id}>
                {user.full_name}
              </option>
            ))}
          </select>
          <input aria-label="Rol en el proyecto" placeholder="Rol en el proyecto" value={memberRole} onChange={(event) => setMemberRole(event.target.value)} />
          <input
            type="number" min={0} max={100} aria-label="Asignación (%)"
            placeholder="Asignación (%)"
            value={memberAllocation}
            onChange={(event) => setMemberAllocation(event.target.value)}
          />
          <label className="checkbox-row">
            <input type="checkbox" checked={memberRequired} onChange={(event) => setMemberRequired(event.target.checked)} />
            Requerido
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={memberPublishing} onChange={(event) => setMemberPublishing(event.target.checked)} />
            Puede publicar documentos
          </label>
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={!canAssign}>
              {savingMember ? "Guardando..." : "Asignar"}
            </button>
            <button className="button button-ghost" type="button" onClick={() => setMemberOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>}
      </Modal>

      <Modal isOpen={requirementOpen} title="Agregar requerimiento" onClose={() => setRequirementOpen(false)}>
        <form className="entity-form" onSubmit={handleAddRequirement}>
          {skillsError ? <p className="form-error" role="alert">No se pudo cargar la lista de habilidades.</p> : null}
          <select aria-label="Habilidad" value={requirementSkillId} onChange={(event) => setRequirementSkillId(event.target.value)} required>
            <option value="">Selecciona una habilidad</option>
            {skills.map((skill) => (
              <option key={skill.id} value={skill.id}>
                {skill.name}
              </option>
            ))}
          </select>
          <input aria-label="Nivel" placeholder="Nivel (ej: Senior)" value={requirementLevel} onChange={(event) => setRequirementLevel(event.target.value)} />
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={requirementRequired}
              onChange={(event) => setRequirementRequired(event.target.checked)}
            />
            Requerido
          </label>
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={savingRequirement}>
              {savingRequirement ? "Guardando..." : "Agregar"}
            </button>
            <button className="button button-ghost" type="button" onClick={() => setRequirementOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
