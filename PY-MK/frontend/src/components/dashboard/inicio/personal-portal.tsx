"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { usePortalUser } from "@/components/dashboard/portal-guard";
import { getMisMenus, type AuthUser } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { MyServices } from "@/components/servicios/mis-servicios";
import { QueryNotice } from "./personal-chart";

/** Comparte la consulta del menú lateral. Un fallo de revalidación oculta también la vista anterior. */
export function PortalAccess({ path, children }: {
  path: "/portal" | "/portal/projects";
  children: (user: AuthUser, visible: string[]) => ReactNode;
}) {
  const user = usePortalUser();
  const menus = useQuery({
    queryKey: [...QK.navMe(), user.role, user.id],
    queryFn: getMisMenus,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
  });
  if (!menus.isSuccess) return <QueryNotice name="el menú del portal" query={menus} />;
  const allowed = user.role === "client" || (user.role === "partner" && path === "/portal/projects");
  const visible = Number.isSafeInteger(user.id) && menus.data.role === user.role && allowed
    ? menus.data.portal?.filter(route => !menus.data.blocked.some(item => route === item || route.startsWith(`${item}/`)))
    : null;
  if (visible && user.role === "partner" && menus.data.personal_services_only === true &&
    !menus.data.blocked.some(item => item === "/dashboard/services" || path === item || path.startsWith(item + "/"))) {
    return (
      <section className="page-stack">
        <h2>Mis servicios</h2>
        <p className="muted-small">Todavía no tienes proyectos asignados.</p>
        <MyServices viewerId={user.id} />
      </section>
    );
  }
  if (!visible?.includes(path)) {
    return <p className="state-panel" role="status">{user.role === "partner"
      ? "No tienes proyectos disponibles."
      : "Esta sección no está disponible para tu cuenta."}</p>;
  }
  return children(user, visible);
}
