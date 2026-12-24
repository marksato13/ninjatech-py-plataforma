"use client";

import {
  AlertTriangle,
  AppWindow,
  BarChart3,
  BookOpen,
  CalendarClock,
  Boxes,
  BriefcaseBusiness,
  Building2,
  ClipboardList,
  Code2,
  ChevronDown,
  ChevronUp,
  FileBarChart2,
  FolderKanban,
  Globe,
  GraduationCap,
  Inbox,
  Layers,
  LayoutDashboard,
  ListChecks,
  Lock,
  Plug,
  Rocket,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  ShieldAlert,
  Stethoscope,
  Gauge,
  Target,
  Ticket,
  UserCheck,
  Users,
  X,
  LayoutGrid,
  Lightbulb,
  Armchair,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";

import { getStoredUser } from "@/lib/auth";
import { formatDashboardRoleLabel } from "@/lib/role-utils";
import { getMisMenus } from "@/lib/api";
import { TRAINING_PATH, usePendingApprovals } from "@/lib/hooks/use-pending-approvals";
import { QK } from "@/lib/query-keys";
import { rutaDisponible } from "@/lib/capsulas";
import { type Linea, useModo, visibleMenuPath } from "@/lib/modo";

type NavItem = {
  label: string;
  href: string;
  icon: React.ReactNode;
  section?: "Cartera" | "Catálogo";
  audience?: "admin" | "collaborator" | "super_admin";
};
type NavGroup = {
  id: string;
  label: string;
  line?: Linea;
  items: NavItem[];
};

const IC = (Icon: React.ElementType) => <Icon size={20} strokeWidth={1.75} aria-hidden="true" />;

// Las secciones son rótulos. Cada enlace conserva su ruta y su visibilidad individual.
const navGroups: NavGroup[] = [
  {
    id: "home",
    label: "Inicio",
    items: [
      { label: "Resumen", href: "/dashboard", icon: IC(BarChart3) },
      { label: "Mis tareas", href: "/dashboard/mis-tareas", icon: IC(ListChecks) },
      { label: "Mis órdenes", href: "/dashboard/mis-ordenes", icon: IC(ClipboardList), audience: "collaborator" },
    ],
  },
  {
    id: "commercial",
    label: "Comercial",
    items: [
      { section: "Cartera", label: "Posibles clientes", href: "/dashboard/leads", icon: IC(Target), audience: "admin" },
      { section: "Cartera", label: "Clientes", href: "/dashboard/clients", icon: IC(Building2) },
      { section: "Catálogo", label: "Soluciones", href: "/dashboard/soluciones", icon: IC(LayoutGrid), audience: "admin" },
      { section: "Catálogo", label: "Servicios", href: "/dashboard/services", icon: IC(Layers), audience: "admin" },
      { section: "Catálogo", label: "Contenidos", href: "/dashboard/contenidos", icon: IC(Globe), audience: "admin" },
      { label: "Solicitudes y cotizaciones", href: "/dashboard/work-requests", icon: IC(Inbox), audience: "admin" },
    ],
  },
  {
    id: "operations",
    label: "Proyectos y trabajo",
    items: [
      { label: "Ideas de proyecto", href: "/dashboard/ideas", icon: IC(Lightbulb), audience: "admin" },
      { label: "Proyectos", href: "/dashboard/projects", icon: IC(FolderKanban) },
      { label: "Órdenes de trabajo", href: "/dashboard/work-orders", icon: IC(ClipboardList), audience: "admin" },
      { label: "Agenda de trabajo", href: "/dashboard/work-windows", icon: IC(CalendarClock) },
      { label: "Tickets", href: "/dashboard/support-tickets", icon: IC(Ticket) },
    ],
  },
  {
    id: "dev-tools",
    label: "Ninja Dev",
    line: "dev",
    items: [
      { label: "Panel Ninja Dev", href: "/dashboard/panel-dev", icon: IC(LayoutDashboard) },
      { label: "Sistemas", href: "/dashboard/sistemas", icon: IC(AppWindow) },
      { label: "Despliegues", href: "/dashboard/despliegues", icon: IC(Rocket) },
      { label: "Guía Ninja Dev", href: "/dashboard/ninja-dev", icon: IC(Code2) },
    ],
  },
  {
    id: "sec-tools",
    label: "Ninja Sec",
    line: "sec",
    items: [
      { label: "Revisiones", href: "/dashboard/security-reviews", icon: IC(ShieldCheck) },
      { label: "Encargos de auditoría", href: "/dashboard/audits", icon: IC(ClipboardList) },
      { label: "Riesgos", href: "/dashboard/risks", icon: IC(AlertTriangle) },
      { label: "Vulnerabilidades", href: "/dashboard/vulnerabilities", icon: IC(ShieldAlert) },
      { label: "Dispositivos", href: "/dashboard/devices", icon: IC(Server) },
      { label: "Catálogo de equipos", href: "/dashboard/catalog-devices", icon: IC(Boxes) },
      { label: "NetDoctor", href: "/dashboard/netdoctor", icon: IC(Stethoscope) },
      { label: "Arquitectura empresarial", href: "/dashboard/architecture", icon: IC(Layers) },
      { label: "Guía SGSI", href: "/dashboard/sgsi", icon: IC(BookOpen) },
      { label: "Controles SGSI", href: "/dashboard/compliance", icon: IC(ListChecks) },
      { label: "Integraciones", href: "/dashboard/integrations", icon: IC(Plug) },
      { label: "Hardening", href: "/dashboard/hardening", icon: IC(Lock) },
      { label: "Informe SOC", href: "/dashboard/soc-report", icon: IC(Gauge) },
    ],
  },
  {
    id: "team",
    label: "Equipo",
    items: [
      { label: "Oficina", href: "/dashboard/oficina", icon: IC(Armchair) },
      { label: "Carnalitos", href: "/dashboard/collaborators", icon: IC(UserCheck) },
      { label: "Formación", href: TRAINING_PATH, icon: IC(GraduationCap) },
      { label: "Usuarios", href: "/dashboard/users", icon: IC(Users), audience: "admin" },
      { label: "Postulaciones", href: "/dashboard/applications", icon: IC(BriefcaseBusiness), audience: "admin" },
    ],
  },
  {
    id: "control",
    label: "Control",
    items: [
      { label: "Reportes", href: "/dashboard/reports", icon: IC(FileBarChart2), audience: "admin" },
      { label: "Auditoría", href: "/dashboard/audit", icon: IC(ScrollText), audience: "super_admin" },
      { label: "Configuración", href: "/dashboard/settings", icon: IC(Settings), audience: "admin" },
    ],
  },
];

function currentItem(pathname: string, role: string) {
  const [, , segment] = pathname.split("/");
  if (!segment) return "/dashboard";
  if (segment === "quotes") return "/dashboard/work-requests";
  if (segment === "work-orders" && role === "collaborator") return "/dashboard/mis-ordenes";
  return `/dashboard/${segment}`;
}

type SidebarProps = {
  isOpen?: boolean;
  isCollapsed?: boolean;
  onClose?: () => void;
};

export function Sidebar({ isOpen = false, isCollapsed = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  const user = getStoredUser();
  const role = user?.role ?? "";

  const isAdmin = role === "super_admin" || role === "admin";
  // El modo filtra solo para quien puede elegirlo; el resto ve su menu completo.
  const modoElegido = useModo();
  const modo = isAdmin ? modoElegido : "todo";
  const menus = useQuery({
    queryKey: QK.navMe(),
    queryFn: getMisMenus,
    staleTime: 60_000,
  });
  // Nunca reutilizar una respuesta de otro perfil, ni datos anteriores tras un error.
  const nav = menus.isSuccess && !menus.isPlaceholderData && menus.data?.role === role && (isAdmin || role === "collaborator")
    && Array.isArray(menus.data.staff) && Array.isArray(menus.data.blocked)
    ? menus.data : null;
  const visible = new Set(nav?.staff?.filter(path => !nav.blocked.includes(path)));
  const current = currentItem(pathname, role);
  const [overrides, setOverrides] = useState<Record<string, { open: boolean; path: string }>>({});

  function visibleItem(item: NavItem, groupLine?: Linea) {
    if (!nav || !visible.has(item.href) || !rutaDisponible(item.href)) return false;
    if (item.audience && (item.audience === "admin" ? !isAdmin : item.audience !== role)) return false;

    return visibleMenuPath(nav, item.href, modo, groupLine);
  }

  const groups = navGroups.map(group => ({
    ...group, items: group.items.filter(item => visibleItem(item, group.line)),
  })).filter(group => group.items.length > 0);
  const showTraining = groups.some(group => group.items.some(item => item.href === TRAINING_PATH));
  const { count } = usePendingApprovals(showTraining ? user : null, menus);

  return (
    <aside id="main-sidebar" className={`sidebar ${isOpen ? "sidebar--open" : ""} ${isCollapsed ? "sidebar--collapsed" : ""}`}>

      {/* Brand */}
      <div className="brand-block sidebar-header">
        <div className="logo-space logo-space--marca">
          <Image src="/brand/icono-cabeza.webp" alt="Ninja Tech" width={36} height={36} priority />
        </div>
        {!isCollapsed && (
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text)" }}>Ninja Tech</p>
            <span className="pill" style={{ fontSize: "0.75rem", padding: 0, border: 0, background: "none", color: "var(--muted)" }}>
              {formatDashboardRoleLabel(role)}
            </span>
          </div>
        )}
        <button
          className="sidebar-close button button-ghost button-icon"
          type="button"
          aria-label="Cerrar menú"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      {/* Nav */}
      <nav className="sidebar-nav sidebar-staff" aria-label="Navegación principal">
        {menus.isError && <button type="button" className="button" onClick={() => menus.refetch()}>Reintentar menú</button>}
        {groups.map((group) => {
          const { items } = group;
          const active = items.some(item => item.href === current);
          const override = overrides[group.id];
          // Al entrar por un enlace de Inicio o de la campana se revela el destino.
          const expanded = isCollapsed || (active && override?.path !== pathname) ||
            (override?.open ?? (["home", "commercial", "operations"].includes(group.id) || group.line === modo));
          return (
            <div className="sidebar-group" key={group.id}>
              {!isCollapsed && (
                <button
                  className="sidebar-group-header"
                  type="button"
                  onClick={() => setOverrides(prev => ({ ...prev, [group.id]: { open: !expanded, path: pathname } }))}
                  aria-expanded={expanded}
                  aria-controls={`staff-nav-${group.id}`}
                  data-current={active}
                >
                  <span className="sidebar-group-title">{group.label}</span>
                  <span className="sidebar-group-toggle" aria-hidden="true">
                    {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </span>
                </button>
              )}
              <div className="sidebar-group-items" id={`staff-nav-${group.id}`} hidden={!expanded}>
                {items.map((item, index) => {
                  const label = item.href === "/dashboard" && role === "collaborator" ? "Mi trabajo" : item.label;
                  const pending = item.href === TRAINING_PATH ? count : null;
                  const accessibleLabel = pending
                    ? `${label}, ${pending === 1 ? "1 habilidad o certificación" : `${pending} habilidades y certificaciones`} por validar`
                    : label;
                  const selected = current === item.href;
                  const previous = items[index - 1]?.section;
                  return (
                    <Fragment key={item.href}>
                      {!isCollapsed && item.section && item.section !== previous &&
                        <div className="sidebar-subtitle">{item.section}</div>}
                      <Link
                        onClick={onClose}
                        aria-current={selected ? (pathname === item.href ? "page" : "location") : undefined}
                        href={item.href}
                        className={selected ? "nav-item nav-item-active" : "nav-item"}
                        data-separate={!!previous && !item.section}
                        aria-label={accessibleLabel}
                        title={isCollapsed ? accessibleLabel : undefined}
                      >
                        <span className="nav-item-icon-wrap">{item.icon}</span>
                        {!isCollapsed && <strong>{label}</strong>}
                        {pending !== null && (
                          <span className="badge badge-pending" aria-hidden="true">{pending}</span>
                        )}
                      </Link>
                    </Fragment>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
