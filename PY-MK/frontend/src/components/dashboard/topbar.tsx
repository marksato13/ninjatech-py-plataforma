import { FileBarChart2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useQuery } from "@tanstack/react-query";
import { getMisMenus } from "@/lib/api";
import { useModo, visibleMenuPath } from "@/lib/modo";
import { rutaDisponible } from "@/lib/capsulas";
import { QK } from "@/lib/query-keys";
import { AppHeader } from "./app-header";
import { UserMenu } from "./user-menu";
import { NotificationCenter } from "./alerts-widget";
import { SelectorModo } from "./selector-modo";
import { Buscador } from "./buscador";

type TopbarProps = {
  user: { name: string; role: string; email: string; avatar_url?: string | null } | null;
  expanded: boolean;
  onMenuClick?: () => void;
};

const topbarTitles: Record<string, { title: string }> = {
  "/dashboard":                    { title: "Resumen" },
  "/dashboard/ninja-dev":          { title: "Guía Ninja Dev" },
  "/dashboard/panel-dev":          { title: "Panel Ninja Dev" },
  "/dashboard/sistemas":           { title: "Sistemas" },
  "/dashboard/despliegues":        { title: "Despliegues" },
  "/dashboard/clients":            { title: "Clientes" },
  "/dashboard/integrations":       { title: "Integraciones" },
  "/dashboard/integrations/eventos": { title: "Eventos de seguridad" },
  "/dashboard/devices":            { title: "Dispositivos" },
  "/dashboard/security-reviews":   { title: "Revisiones" },
  "/dashboard/audits":            { title: "Encargos de auditoría" },
  "/dashboard/support-tickets":    { title: "Tickets" },
  "/dashboard/reports":            { title: "Reportes" },
  "/dashboard/leads":              { title: "Posibles clientes" },
  "/dashboard/soluciones":         { title: "Soluciones" },
  "/dashboard/ideas":              { title: "Ideas de proyecto" },
  "/dashboard/work-windows":       { title: "Agenda de trabajo" },
  "/dashboard/work-requests":      { title: "Solicitudes y cotizaciones" },
  "/dashboard/cobros":            { title: "Cobros" },
  "/dashboard/quotes":             { title: "Cotización" },
  "/dashboard/work-orders":        { title: "Órdenes de trabajo" },
  "/dashboard/mis-ordenes":        { title: "Mis órdenes" },
  "/dashboard/mis-tareas":         { title: "Mis tareas" },
  "/dashboard/perfil":             { title: "Tu perfil" },
  "/dashboard/services":           { title: "Servicios" },
  "/dashboard/contenidos":         { title: "Contenidos" },
  "/dashboard/projects":           { title: "Proyectos" },
  "/dashboard/users":              { title: "Usuarios" },
  "/dashboard/collaborators":      { title: "Carnalitos" },
  "/dashboard/applications":       { title: "Postulaciones" },
  "/dashboard/audit":              { title: "Registro de auditoría" },
  "/dashboard/risks":              { title: "Riesgos" },
  "/dashboard/vulnerabilities":    { title: "Vulnerabilidades" },
  "/dashboard/sgsi":               { title: "Guía SGSI" },
  "/dashboard/compliance":        { title: "Controles SGSI" },
  "/dashboard/netdoctor":          { title: "NetDoctor" },
  "/dashboard/architecture":      { title: "Arquitectura empresarial" },
  "/dashboard/catalog-devices":    { title: "Catálogo de equipos" },
  "/dashboard/hardening":          { title: "Hardening" },
  "/dashboard/soc-report":         { title: "Informe SOC" },
  "/dashboard/oficina":            { title: "Oficina" },
  "/dashboard/formacion":          { title: "Formación" },
  "/dashboard/settings":           { title: "Configuración" },
};

// La ruta mas larga que coincide gana: antes "/dashboard" atrapaba "/dashboard/risks"
// y toda pagina sin entrada propia se titulaba "Dashboard".
function resolveTitle(pathname: string) {
  if (topbarTitles[pathname]) return topbarTitles[pathname];
  const match = Object.entries(topbarTitles)
    .filter(([path]) => path !== "/dashboard" && pathname.startsWith(`${path}/`))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return match?.[1] ?? { title: "Panel" };
}

export function Topbar({ user, expanded, onMenuClick }: TopbarProps) {
  const pathname = usePathname();
  const copy = resolveTitle(pathname);
  const menus = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000 });
  const admin = user?.role === "super_admin" || user?.role === "admin";
  const mode = useModo();
  const allowed = (path: string) => menus.isSuccess && !menus.isPlaceholderData && menus.data.role === user?.role &&
    Array.isArray(menus.data.staff) && menus.data.staff.includes(path) && Array.isArray(menus.data.blocked)
    && !menus.data.blocked.includes(path) && rutaDisponible(path)
    && visibleMenuPath(menus.data, path, admin ? mode : "todo");
  const showSettings = Boolean(allowed("/dashboard/settings"));
  // Con una sola familia se mantienen visibles las asignaciones de otras líneas (#239).
  const showMode = admin && menus.isSuccess && !menus.isPlaceholderData && menus.data.role === user?.role &&
    Array.isArray(menus.data.staff) && Array.isArray(menus.data.families) && menus.data.families.includes("sec") && menus.data.families.includes("dev");

  return (
    <AppHeader
      home={user?.role === "collaborator" ? "Mi trabajo" : "Inicio"}
      section={pathname !== "/dashboard" && allowed("/dashboard") ? "/dashboard" : undefined}
      title={pathname === "/dashboard" && user?.role === "collaborator" ? "Mi trabajo" : copy.title}
      expanded={expanded}
      onToggle={onMenuClick}
      actions={
        <>
          <Buscador />
          {showMode && <SelectorModo />}
          {admin && allowed("/dashboard/reports") && (
            <Link className="button button-ghost topbar-reportes" href="/dashboard/reports">
              <FileBarChart2 size={18} aria-hidden="true" /> Reportes
            </Link>
          )}
          <NotificationCenter />
        </>
      }
    >
      {user && <UserMenu name={user.name || user.email} role={user.role} profile="/dashboard/perfil" settings={showSettings} photo={user.avatar_url} />}
    </AppHeader>
  );
}
