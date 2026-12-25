import { request } from "./client";

export type ProjectItem = { admin_summary?: string | null; id: number; can_manage_team?: boolean; name: string; status: string; description?: string | null; organization_id?: number | null; client_id?: number | null; project_type_id?: number | null; area_id?: number | null; service_id?: number | null; product_id?: number | null; start_date?: string | null; end_date?: string | null; budget_label?: string | null; created_at?: string | null; updated_at?: string | null; line_id?: number | null; line_name?: string | null; line_family?: "sec" | "dev" | null };
/** business_line: "sec" (Ninja Sec), "dev" (Ninja Dev) o null (de las dos). */
export type AreaItem = { id: number; name: string; slug: string; is_active: boolean; business_line?: "sec" | "dev" | null };
export type ProjectTypeItem = { id: number; name: string; slug: string; is_active: boolean };
export type ProductItem = { id: number; name: string; slug: string; summary?: string | null; is_active: boolean; area_id?: number | null; project_type_id?: number | null };
export type ProjectMemberItem = { id: number; project_id: number; user_id: number; role_in_project?: string | null; allocation_percentage?: number | null; can_publish_docs: boolean; assignment_type: string; is_required: boolean; joined_at?: string | null; user_name?: string | null; user_email?: string | null; user_role_code?: string | null };
export type ProjectRequirementItem = { id: number; project_id: number; skill_id: number; level?: string | null; is_required: boolean; created_at?: string | null; skill_name?: string | null };
export type ProjectRecommendationItem = { id: number; project_id: number; user_id: number; score: number; status?: string | null; reason_json?: string | null; created_at?: string | null; user_name?: string | null; user_email?: string | null };
export type TaskEvidence = { kind: "ticket" | "finding"; id: number; title: string; review_id?: number | null };
export type TaskEvidenceInput = { ticket_id?: number | null; finding_id?: number | null };
export type ProjectTaskItem = { evidence?: TaskEvidence | null; id: number; organization_id: number; project_id: number; project_name: string; assigned_user_id: number; assigned_user_name: string; title: string; description?: string | null; status: string; created_at?: string | null; updated_at?: string | null };

export function getProjectSummaries() {
  return request<{ name: string; summary: string }[]>("/projects/summaries/available");
}

export async function getProjects(): Promise<ProjectItem[]> { return request<ProjectItem[]>("/projects/"); }
export async function getProject(id: number): Promise<ProjectItem> { return request<ProjectItem>(`/projects/${id}`); }
export async function createProject(payload: { admin_summary?: string | null; organization_id: number; client_id?: number | null; project_type_id?: number | null; service_id?: number | null; product_id?: number | null; area_id?: number | null; name: string; description?: string | null; status?: string; start_date?: string | null; end_date?: string | null; budget_label?: string | null }): Promise<ProjectItem> { return request<ProjectItem>("/projects/", { method: "POST", body: JSON.stringify(payload) }); }
/** Solo funciona si el proyecto todavía no tiene cliente. */
export async function assignProjectClient(id: number, clientId: number): Promise<ProjectItem> { return request<ProjectItem>(`/projects/${id}/client`, { method: "PUT", body: JSON.stringify({ client_id: clientId }) }); }
export async function updateProject(id: number, payload: { admin_summary?: string | null; name?: string | null; description?: string | null; status?: string | null; start_date?: string | null; end_date?: string | null; budget_label?: string | null; project_type_id?: number | null; area_id?: number | null; service_id?: number | null; product_id?: number | null }): Promise<ProjectItem> { return request<ProjectItem>(`/projects/${id}`, { method: "PUT", body: JSON.stringify(payload) }); }
export async function deleteProject(id: number): Promise<{ message: string }> { return request<{ message: string }>(`/projects/${id}`, { method: "DELETE" }); }

export async function getAreas(): Promise<AreaItem[]> { return request<AreaItem[]>("/areas"); }
export async function createArea(payload: { name: string; slug?: string | null; business_line?: "sec" | "dev" | null }): Promise<AreaItem> { return request<AreaItem>("/areas", { method: "POST", body: JSON.stringify(payload) }); }
export async function updateArea(id: number, payload: { name?: string | null; is_active?: boolean | null; business_line?: "sec" | "dev" | null; confirm_deactivation?: boolean }): Promise<AreaItem> { return request<AreaItem>(`/areas/${id}`, { method: "PUT", body: JSON.stringify(payload) }); }
export async function getAreaUsage(id: number): Promise<{ in_use_by: number }> { return request<{ in_use_by: number }>(`/areas/${id}/usage`); }

export async function getProjectTypes(): Promise<ProjectTypeItem[]> { return request<ProjectTypeItem[]>("/project-types"); }
export async function createProjectType(payload: { name: string; slug?: string | null }): Promise<ProjectTypeItem> { return request<ProjectTypeItem>("/project-types", { method: "POST", body: JSON.stringify(payload) }); }
export async function updateProjectType(id: number, payload: { name?: string | null; is_active?: boolean | null; confirm_deactivation?: boolean }): Promise<ProjectTypeItem> { return request<ProjectTypeItem>(`/project-types/${id}`, { method: "PUT", body: JSON.stringify(payload) }); }
export async function getProjectTypeUsage(id: number): Promise<{ in_use_by: number }> { return request<{ in_use_by: number }>(`/project-types/${id}/usage`); }

export async function getProducts(): Promise<ProductItem[]> { return request<ProductItem[]>("/products"); }
export async function getProductsForManagement(): Promise<ProductItem[]> {
  return request<ProductItem[]>("/products/manage");
}
export type ProductInput = { name: string; area_id: number | null; summary: string | null };
export async function createProduct(payload: ProductInput): Promise<ProductItem> {
  return request<ProductItem>("/products", { method: "POST", body: JSON.stringify(payload) });
}
export async function updateProduct(id: number, payload: Partial<ProductInput> | {
  is_active: boolean; confirm_deactivation?: boolean;
}): Promise<ProductItem> {
  const method = "is_active" in payload ? "PUT" : "PATCH";
  return request<ProductItem>(`/products/${id}`, { method, body: JSON.stringify(payload) });
}
export async function getProductUsage(id: number): Promise<{ in_use_by: number }> {
  return request<{ in_use_by: number }>(`/products/${id}/usage`);
}

export async function getProjectMembers(projectId: number): Promise<ProjectMemberItem[]> { return request<ProjectMemberItem[]>(`/project-members?project_id=${projectId}`); }
export async function getAllProjectMembers(): Promise<ProjectMemberItem[]> { return request<ProjectMemberItem[]>("/project-members"); }
export async function createProjectMember(payload: { project_id: number; user_id: number; role_in_project?: string | null; allocation_percentage?: number | null; can_publish_docs?: boolean; assignment_type?: string; is_required?: boolean }): Promise<{ message: string }> { return request<{ message: string }>("/project-members", { method: "POST", body: JSON.stringify(payload) }); }
export async function deleteProjectMember(id: number): Promise<void> { return request<void>(`/project-members/${id}`, { method: "DELETE" }); }
export async function getProjectRequirements(projectId: number): Promise<ProjectRequirementItem[]> { return request<ProjectRequirementItem[]>(`/project-requirements?project_id=${projectId}`); }
export async function createProjectRequirement(payload: { project_id: number; skill_id: number; level?: string | null; is_required?: boolean }): Promise<ProjectRequirementItem> { return request<ProjectRequirementItem>("/project-requirements", { method: "POST", body: JSON.stringify(payload) }); }
export async function deleteProjectRequirement(id: number): Promise<void> { await request<void>(`/project-requirements/${id}`, { method: "DELETE" }); }
export async function getProjectRecommendations(projectId: number, refresh = false): Promise<ProjectRecommendationItem[]> { return request<ProjectRecommendationItem[]>(`/project-recommendations?project_id=${projectId}${refresh ? "&refresh=true" : ""}`); }

export async function getProjectTasks(projectId?: number): Promise<ProjectTaskItem[]> { return request<ProjectTaskItem[]>(`/project-tasks/${projectId ? `?project_id=${projectId}` : ""}`); }
export type GitHubTask = {
  repository_id: number;
  project_id: number;
  project_name: string;
  number: number;
  title: string;
  status: "pending" | "in_progress" | "done";
  url: string;
  milestone: string | null;
  branch: string | null;
  /** 0 de 0 significa que no tiene subtareas, no que esten todas sin hacer. */
  subtasks_done: number;
  subtasks_total: number;
  /** De que tarea cuelga. Puede venir aunque el padre no sea tuyo. */
  parent_number: number | null;
  parent_title: string | null;
};
export const getMyGitHubTasks = () =>
  request<{ issues: GitHubTask[]; unavailable_repositories: number }>("/project-tasks/github");
export type TeamGitHubTask = GitHubTask & { assignees: string[] };
export const getTeamGitHubTasks = (projectId: number, signal?: AbortSignal) =>
  request<{ issues: TeamGitHubTask[]; unavailable_repositories: number }>(
    `/project-tasks/github/team?project_id=${projectId}`, { signal },
  );
export async function createProjectTask(payload: TaskEvidenceInput & { project_id: number; assigned_user_id: number; expected_member_id?: number; title: string; description?: string | null; status?: string }): Promise<ProjectTaskItem> { return request<ProjectTaskItem>("/project-tasks/", { method: "POST", body: JSON.stringify(payload) }); }
export async function updateProjectTask(id: number, payload: TaskEvidenceInput & { expected_member_id?: number; title?: string | null; description?: string | null; status?: string | null; assigned_user_id?: number | null }): Promise<ProjectTaskItem> { return request<ProjectTaskItem>(`/project-tasks/${id}`, { method: "PUT", body: JSON.stringify(payload) }); }
export async function deleteProjectTask(id: number): Promise<{ message: string }> { return request<{ message: string }>(`/project-tasks/${id}`, { method: "DELETE" }); }

/** El colaborador mueve el estado de SU tarea; un admin, la de cualquiera. Titulo y responsable siguen siendo del admin. */
export async function updateMyTaskStatus(id: number, status: "pending" | "in_progress" | "done"): Promise<ProjectTaskItem> {
  return request<ProjectTaskItem>(`/project-tasks/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
}

export type TipoRelacion = "migration" | "depends_on" | "continues" | "part_of" | "maintains" | "related";
export type RelacionProyecto = { id: number; kind: TipoRelacion; label: string; outgoing: boolean; project_id: number; project_name: string; project_status: string; note: string | null };
export async function getProjectLinks(id: number): Promise<RelacionProyecto[]> { return request<RelacionProyecto[]>(`/projects/${id}/links`); }
export async function createProjectLink(id: number, datos: { to_project_id: number; kind: TipoRelacion; note: string | null }): Promise<RelacionProyecto> { return request<RelacionProyecto>(`/projects/${id}/links`, { method: "POST", body: JSON.stringify(datos) }); }
export async function deleteProjectLink(id: number, linkId: number): Promise<void> { return request<void>(`/projects/${id}/links/${linkId}`, { method: "DELETE" }); }

/** Repositorios donde se trabaja el proyecto. El cliente no los ve. */
export type RepositorioProyecto = { id: number; name: string; url: string; template_code: string | null };
type RepositoryInput = { name: string; template_code?: string | null };
export const getProjectRepositories = (projectId: number) => request<RepositorioProyecto[]>(`/projects/${projectId}/repositories`);
export const createProjectRepository = (projectId: number, d: RepositoryInput & { url: string }) =>
  request<RepositorioProyecto>(`/projects/${projectId}/repositories`, { method: "POST", body: JSON.stringify(d) });
export const updateProjectRepository = (projectId: number, id: number, d: Required<RepositoryInput> & { url?: string }) =>
  request<RepositorioProyecto>(`/projects/${projectId}/repositories/${id}`, { method: "PUT", body: JSON.stringify(d) });
export type PedidoAcceso = {
  id: number; repository_id: number; requested_by: number; requester_name: string | null; github_user: string;
  note: string | null; status: "pendiente" | "concedido" | "rechazado"; resolved_at: string | null; created_at: string;
};
export const getRepositoryAccessRequests = (projectId: number) =>
  request<PedidoAcceso[]>(`/projects/${projectId}/repositories/access-requests`);
export const requestRepositoryAccess = (projectId: number, repositoryId: number, d: { github_user: string; note?: string }) =>
  request<PedidoAcceso>(`/projects/${projectId}/repositories/${repositoryId}/access-requests`, { method: "POST", body: JSON.stringify(d) });
export const answerRepositoryAccess = (projectId: number, id: number, status: "concedido" | "rechazado") =>
  request<PedidoAcceso>(`/projects/${projectId}/repositories/access-requests/${id}`, { method: "PUT", body: JSON.stringify({ status }) });
export const deleteProjectRepository = (projectId: number, id: number) =>
  request<void>(`/projects/${projectId}/repositories/${id}`, { method: "DELETE" });

export const getTaskEvidence = (projectId: number) =>
  request<TaskEvidence[]>(`/project-tasks/evidence?project_id=${projectId}`);

export const getLinkedTasks = (kind: TaskEvidence["kind"], id: number) =>
  request<ProjectTaskItem[]>(`/project-tasks/?${kind}_id=${id}`);

export type TicketProject = { project_id: number | null; project_name: string | null };
export const getTicketProject = (ticketId: number) =>
  request<TicketProject>(`/project-tasks/evidence/tickets/${ticketId}`);
export const linkTicketProject = (ticketId: number, projectId: number) =>
  request<TicketProject>(`/project-tasks/evidence/tickets/${ticketId}`, {
    method: "PUT", body: JSON.stringify({ project_id: projectId }),
  });
