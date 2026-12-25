export function formatRoleLabel(role: string) {
  const normalized = role?.toLowerCase?.() ?? "";
  const map: Record<string, string> = {
    super_admin: "Super Admin",
    admin: "Admin",
    collaborator: "Colaborador",
    client: "Cliente",
    partner: "Aliado",
  };
  return map[normalized] ?? role.replaceAll("_", " ");
}

/** Etiquetas de cuenta del dashboard. Los códigos de rol conservan su significado. */
export function formatDashboardRoleLabel(role: string) {
  return role.toLowerCase() === "collaborator" ? "Carnalito" : formatRoleLabel(role);
}

export function formatDashboardModuleLabel(key: string, label: string) {
  return key === "collaborators" || key === "/dashboard/collaborators" ? "Carnalitos" : label;
}

export function getAccessLabel(role: string) {
  const normalized = role?.toLowerCase?.() ?? "";
  const map: Record<string, string> = {
    super_admin: "Control total",
    admin: "Administración",
    collaborator: "Operación",
    client: "Cliente",
    partner: "Aliado",
  };
  return map[normalized] ?? "Personalizado";
}

export function getRoleBadgeClass(role: string) {
  const normalized = role?.toLowerCase?.() ?? "";
  const map: Record<string, string> = {
    super_admin: "badge-role-super-admin",
    admin: "badge-role-admin",
    collaborator: "badge-role-collaborator",
    client: "badge-role-client",
  };
  return map[normalized] ?? "badge-role-default";
}

export function formatClientStatus(status: string) {
  const normalized = status?.toLowerCase?.() ?? "";
  const map: Record<string, string> = {
    active: "Activo",
    paused: "Pausado",
    prospect: "Prospecto",
  };
  return map[normalized] ?? status;
}

export function getStatusBadgeClass(status: string) {
  const normalized = status?.toLowerCase?.() ?? "";
  switch (normalized) {
    case "new":
    case "review":
    case "screening":
    case "on_hold":
      return "badge-pending";
    case "interview":
      return "badge-draft";
    case "offer":
    case "hired":
    case "active":
    case "approved":
    case "available":
      return "badge-active";
    case "rejected":
    case "withdrawn":
      return "badge-rejected";
    case "inactive":
    case "paused":
    case "archived":
    case "offline":
      return "badge-archived";
    case "pending":
    case "prospect":
    case "busy":
      return "badge-pending";
    default:
      return "badge-draft";
  }
}

export function getApprovalStatusLabel(status: string) {
  const normalized = status?.toLowerCase?.() ?? "";
  const map: Record<string, string> = {
    pending: "Pendiente",
    approved: "Aprobado",
    rejected: "Rechazado",
    // effective_status (21-P-02) agrega "expired" sobre las mismas 3
    // bases -- una certificacion aprobada pero vencida.
    expired: "Vencida",
  };
  return map[normalized] ?? status;
}

export function getDocScopeLabel(scope: string) {
  const normalized = scope?.toLowerCase?.() ?? "";
  const map: Record<string, string> = {
    public: "Publico",
    private: "Privado",
    both: "Ambos",
  };
  return map[normalized] ?? scope;
}

export function getDocVisibilityLabel(visibility: string) {
  const normalized = visibility?.toLowerCase?.() ?? "";
  const map: Record<string, string> = {
    internal: "Interno",
    client: "Cliente",
    partner: "Aliado",
  };
  return map[normalized] ?? visibility;
}

export function getInitials(value?: string | null) {
  if (!value) return "NS";
  const parts = value.split(" ").filter(Boolean);
  const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  return initials || "NS";
}

export function getAvatarHue(seed?: string | null) {
  if (!seed) return 220;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash << 5) - hash + seed.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash) % 360;
}
