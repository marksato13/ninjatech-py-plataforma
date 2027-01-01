import { getStoredUser } from "@/lib/auth";

// Centralized TanStack Query key factory
// Usage: queryKey: QK.users()  |  queryClient.invalidateQueries({ queryKey: QK.users() })

export const QK = {
  dashboardGoals: (org: number | null | undefined, id: number, role: string) =>
    ["dashboard-goals", org ?? null, id, role] as const,
  // Auth
  me:              ()                          => ["me"]                         as const,
  myProfile:       ()                          => ["me", "profile"]              as const,

  // Users
  users:           ()                          => ["users"]                      as const,
  user:            (id: number)                => ["users", id]                  as const,

  // Clients
  clients:         ()                          => ["clients"]                    as const,
  allClientSites:  ()                          => ["clients", "sites", "all"]    as const,
  client:          (id: number)                => ["clients", id]                as const,
  clientSites:     (clientId: number)          => ["clients", clientId, "sites"]      as const,
  clientContacts:  (clientId: number)          => ["clients", clientId, "contacts"]   as const,
  clientServices:  (clientId: number)          => ["clients", clientId, "services"]   as const,
  clientAccess:    (clientId: number)          => ["clients", clientId, "access"]     as const,
  portalAccessEvidence: (viewerId: number, clientId: number) =>
    ["clients", clientId, "access", "compliance-evidence", viewerId] as const,
  // Prefijo propio: quien entra o sale de una empresa cambia la lista de todas.
  clientAccessCandidatesAll: ()                => ["client-access-candidates"]  as const,
  clientAccessCandidates: (clientId: number)   => ["client-access-candidates", clientId] as const,

  // Collaborators
  collaborators:   ()                          => ["collaborators"]              as const,

  // Devices
  deviceRenewal:   (viewerId: number, clientId: number) => ["devices", "renewal", viewerId, clientId] as const,
  inventoryEvidence: (viewerId: number, clientId: number) => ["devices", "compliance-evidence", viewerId, clientId] as const,
  configurationEvidence: (viewerId: number, clientId: number) => ["devices", "configuration-evidence", viewerId, clientId] as const,
  devices:         (f?: object)               => ["devices", f]                 as const,
  topology:        (clientId: number)          => ["devices", "topology", clientId] as const,

  // Integrations
  integrations:    (clientId?: number)         => ["integrations", clientId]     as const,
  integration:     (id: number)               => ["integration", id]            as const,

  securityEvents:  (f?: object)               => ["security-events", f]      as const,
  securityEventSummary: (f?: object)          => ["security-events", "summary", f] as const,

  // Security Reviews
  findingEvidence: (viewerId: number, clientId: number) => ["reviews", "compliance-evidence", viewerId, clientId] as const,
  reviews:         (f?: object)               => ["reviews", f]                 as const,
  review:          (id: number)               => ["reviews", id]                as const,

  // Support Tickets
  incidentEvidence: (viewerId: number, clientId: number) => ["tickets", "compliance-evidence", viewerId, clientId] as const,
  tickets:         (f?: object)               => ["tickets", f]                 as const,
  ticket:          (id: number)               => ["tickets", id]                as const,

  // Leads
  leads:           ()                          => ["leads"]                      as const,

  // Projects
  projectSummaries: (viewer: number) => ["projects", "summaries", viewer] as const,
  projects:        ()                          => ["projects"]                   as const,
  projectsPage:    ()                          => ["projects", "pagina"]         as const,
  project:         (id: number)               => ["projects", id]               as const,
  projectTeams:    ()                          => ["project-teams", getStoredUser()?.id ?? null] as const,
  projectMembers:  (id: number)               => ["projects", id, "members"]    as const,

  // Services
  highlights: () => ["homepage", "public"] as const,
  managedHighlights: () => ["services", "homepage", getStoredUser()?.id, getStoredUser()?.organization_id] as const,
  myServices: (userId: number) => ["my-services", userId] as const,
  services:        ()                          => ["services"]                   as const,
  // Fuera de "services": refrescar el catálogo no debe pisar un formulario abierto.
  openRevisions:   ()                          => ["service-revisions", "open"]  as const,
  serviceRevisions: (id: number)               => ["service-revisions", id]      as const,
  serviceRequests: ()                          => ["service-requests"]           as const,

  // Reports
  reports:         ()                          => ["reports"]                    as const,
  reportRuns:      ()                          => ["report-runs"]                as const,

  // Alerts
  allAlerts:       ()                          => ["alerts"]                     as const,
  clientNotices:   ()                          => ["client-notices"]             as const,
  alerts:          (clientId?: number)         => ["alerts", clientId]           as const,
  alertThresholds: (userId: number)            => ["alert-thresholds", userId]   as const,

  // Audit
  audits:          (viewerId: number)          => ["audits", viewerId]            as const,
  auditProgram:    (auditId: number)           => ["audit-program", auditId]      as const,
  cobitObjectives: ()                          => ["cobit-objectives"]            as const,
  auditLogs:       (limit?: number)            => ["audit-logs", limit]          as const,

  // Dashboard
  dashboardSummary: (f?: object)              => ["dashboard-summary", f]       as const,

  // Skills
  skills:          ()                          => ["skills"]                     as const,
  userSkills:      ()                          => ["user-skills"]                as const,
  certifications:  ()                          => ["certifications"]             as const,
  pendingApprovals: ()                          => ["approvals", "pending-count"] as const,
  teamMatrix:      ()                          => ["certifications", "matrix"]   as const,
  projectTeamCerts: (id: number)               => ["certifications", "project", id] as const,

  // Menus editables por rol
  misLineas:       ()                          => ["business-lines", "me", getStoredUser()?.id ?? null] as const,
  navMe:           ()                          => ["nav", "me", getStoredUser()?.id ?? null] as const,
  navConfig:       ()                          => ["nav", "config"]              as const,
  businessLines:   ()                          => ["business-lines"]             as const,
  projectLinks: (id: number)                   => ["project-links", id]          as const,
  moduleAccess: ()                             => ["module-access"]              as const,
  accessMatrix: ()                             => ["module-access", "matrix"]    as const,
  myAccess: ()                                 => ["module-access", "me", getStoredUser()?.id ?? null] as const,
  lineClassification: ()                       => ["business-lines-classification"] as const,
  businessLinesAccess: ()                      => ["business-lines-access"]      as const,
  businessLinesScope: (id: number)             => ["business-lines-scope", id]   as const,

  // Formacion
  studyPlans:      ()                          => ["study", "plans"]           as const,
  studyPlansByLine: (line: string)             => ["study", "plans", line]     as const,
  studyPlan:       (id: number | undefined)    => ["study", "plan", id]        as const,
  studyRepositoryAccess: ()                    => ["study", "repository-access"] as const,
  studyMe:         ()                          => ["study", "me"]              as const,
  studyMine:       (id: number)                => ["study", "me", id]          as const,
  studyTeam:       ()                          => ["study", "team"]            as const,
  studyTeamDetail: (id: number)                => ["study", "team", id]        as const,

  // Seguimiento de proyectos
  tracking:        (id: number)                => ["tracking", id]               as const,
  allianceProjects: (viewerId: number) => ["alliance-projects", viewerId] as const,
  projectAlliances: (id: number, team: boolean, viewerId: number | undefined, role: string | undefined) => ["project-alliances", id, team, viewerId, role] as const,
  projectProfit: (id: number, viewerId: number, manage: boolean) => ["project-profit", id, viewerId, manage] as const,
  projectInbox:    (id: number, team: boolean) => ["project-inbox", id, team] as const,
  trackingPhases:  (id: number)                => ["tracking-phases", id]        as const,
  projectEvidence: (id: number)                => ["project-evidence", id, getStoredUser()?.id ?? null] as const,
  projectPlan:     (id: number)                => ["project-plan", id]           as const,
  projectEstimate: (id: number, userId: number) => ["project-estimate", id, userId] as const,
  paymentMilestones: (id: number)              => ["payment-milestones", id]     as const,
  cobros:          ()                          => ["payment-milestones", "all"]  as const,
  clientPayments:  (clientId?: number)         => ["payment-milestones", "client", ...(clientId ? [clientId] : [])] as const,

  // Ventanas de trabajo
  workWindows:     (f?: object)               => ["work-windows", f]            as const,

  // Ninja Dev (plan 35)
  clientSystems:   (clientId?: number)         => ["client-systems", clientId]   as const,
  clientSystem:    (id: number)                => ["client-systems", "detail", id] as const,
  maintenance:     (id: number, month: string) => ["client-systems", "maintenance", id, month] as const,
  deployments:     (f?: object)               => ["deployments", f]             as const,
  acceptance:      (projectId: number)         => ["acceptance", projectId]      as const,
  acceptanceCoverage: (projectId: number)      => ["acceptance-coverage", projectId] as const,
  levantamiento:   (projectId: number)         => ["levantamiento", projectId]   as const,
  requirementApproval: (projectId: number)    => ["requirement-approval", projectId] as const,

  // Docs
  documentVersions: (id: number, version: number) => ["document-versions", id, version] as const,
  docTypes:        ()                          => ["doc-types"]                  as const,
  projectDocs:     (f?: object)               => ["project-docs", f]            as const,

  // Recruitment
  jobApplications: (f?: object)               => ["job-applications", f]        as const,
  jobApplication:  (id: number)               => ["job-applications", id]       as const,

  // Catalogs
  areas:           ()                          => ["areas"]                      as const,
  projectTypes:    ()                          => ["project-types"]              as const,
  products:        ()                          => ["products"]                   as const,
  productsManagement: ()                       => ["products", "manage"]         as const,
  architectureModels: ()                       => ["architecture-models"]         as const,

  projectSkills:   (projectId: number)         => ["project-requirements", projectId] as const,
  projectRecommendations: (projectId: number)  => ["project-recommendations", projectId] as const,
  projectMembersAll: (userId?: number)         => ["project-members", "all", userId] as const,
  reviewDetail:    (id: number | null)         => ["security-review", id, "detail"] as const,
  portalDocuments: ()                          => ["portal-documents"]            as const,
  accessTemplates: ()                          => ["access", "templates"]        as const,

  // Risks
  riskThreshold: (clientId: number, userId: number) => ["risk-threshold", clientId, userId] as const,
  riskAssets:      (clientId?: number)         => ["risk-assets", clientId]       as const,
  complianceSoa:    (clientId: number)          => ["compliance-soa", clientId]     as const,
  risks:           (clientId?: number)         => ["risks", clientId]             as const,
  riskThreats:     ()                          => ["risk-threats"]                as const,
  riskVulnerabilities: ()                      => ["risk-vulnerabilities"]        as const,
  hostScores:      (clientId?: number)         => ["host-scores", clientId]       as const,

  // Hardening
  hardeningRules:  ()                          => ["hardening-rules"]             as const,
  hardeningEval:   (clientId?: number)         => ["hardening-eval", clientId]    as const,
  hardeningSummary: (clientId?: number)        => ["hardening-summary", clientId] as const,

  // Vulnerability inventory
  deviceCves:      (clientId?: number)         => ["device-cves", clientId]       as const,

  // NetDoctor
  netdoctorIssues: (category?: string)         => ["netdoctor-issues", category]  as const,
  netdoctorTree:   ()                          => ["netdoctor-tree"]              as const,

  // Health score
  healthScore:     (clientId?: number)         => ["health-score", clientId]      as const,

  // Catálogo de equipos
  catalogDevices:  (filters?: Record<string, unknown>) => ["catalog-devices", filters] as const,
  catalogDevice:   (id: number)                => ["catalog-device", id]          as const,

  // Órdenes de trabajo (plan 36)
  workRequests:    ()                          => ["work-requests"]               as const,
  clientWorkRequests: (clientId: number)       => ["work-requests", "client", clientId] as const,
  clientQuotes:    (clientId: number)          => ["quotes", "client", clientId]  as const,
  quotes:          ()                          => ["quotes"]                      as const,
  quote:           (id: number)                => ["quotes", id]                  as const,
  workOrders:      ()                          => ["work-orders"]                 as const,
  /** D-43: horas propias (por tarea u orden) y totales del admin. */
  timeEntries:     (f?: object)                => ["time-entries", "mine", getStoredUser()?.id ?? null, f] as const,
  timeEntriesAll:  ()                          => ["time-entries"]                as const,
  timeSummary:     (f?: object)                => ["time-entries", "summary", getStoredUser()?.id ?? null, f] as const,
  workOrder:       (id: number)                => ["work-orders", id]             as const,
  workOrderRatings: ()                         => ["work-orders", "ratings"]      as const,
  orderDelivery: (id: number, project: number) => ["order-delivery", id, project, getStoredUser()?.id ?? null] as const,
  workOrderProjects: (id: number)              => ["work-order-projects", id, getStoredUser()?.id ?? null] as const,
  projectWorkOrders: (id: number)              => ["work-orders", "project", id, getStoredUser()?.id ?? null] as const,

  niveles:          ()                         => ["growth", "levels"]            as const,
  miProgreso:       ()                         => ["growth", "me"]                as const,
  progresoEquipo:   ()                         => ["growth", "team"]              as const,
  tareasPorValidar: ()                         => ["growth", "pending-tasks"]     as const,

  solutions:        ()                         => ["solutions"]                   as const,
  projectRepositories: (id: number)            => ["project-repositories", id]    as const,
  repositoryAccess: (id: number)               => ["repository-access", id]       as const,
  workflowTemplates: ()                        => ["workflow-templates"]         as const,
  repositoryStructures: ()                    => ["repository-structures"]      as const,
  ideas:            ()                         => ["project-ideas"]               as const,
  oficina:          ()                         => ["oficina-virtual"]             as const,
  relatedProjects:  (id: number)               => ["solutions", "related", id]    as const,

  // Claves raíz para invalidar por prefijo
  ticketsAll: () => ["tickets"] as const,
  workWindowsAll: () => ["work-windows"] as const,
  clientSystemsAll: () => ["client-systems"] as const,
  deploymentsAll: () => ["deployments"] as const,
  studyAll: () => ["study"] as const,
  myTasks: () => ["portal-my-tasks"] as const,
  myGitHubTasks: (userId?: number) => ["my-github-tasks", userId ?? null] as const,
  teamGitHubTasks: (projectId: number, userId: number) => ["team-github-tasks", projectId, userId] as const,
  portalProjectTasks: (id: number) => ["portal-project-tasks", id, getStoredUser()?.id ?? null] as const,
  lastExports: (scope?: object) => scope ? ["last-exports", scope] as const : ["last-exports"] as const,
  userCertificationsAll: () => ["user-certifications", "all"] as const,
  taskEvidence: (project: number) => ["task-evidence", getStoredUser()?.id ?? null, project] as const,
  linkedTasks: (kind: "ticket" | "finding", id: number) =>
    ["portal-my-tasks", "evidence", getStoredUser()?.id ?? null, kind, id] as const,
  ticketProject: (ticket: number) => ["task-ticket", getStoredUser()?.id ?? null, ticket] as const,
} as const;
