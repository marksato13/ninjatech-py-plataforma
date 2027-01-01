"use client";

import { usePathname } from "next/navigation";
import { AppHeader } from "./app-header";
import { UserMenu } from "./user-menu";
import { usePortalUser } from "./portal-guard";
import { clientNavItems } from "./portal-sidebar";
import { Buscador } from "./buscador";
import { AvisosCliente } from "@/components/portal/avisos-cliente";

export function PortalHeader({ onToggleSidebar, expanded }: { onToggleSidebar?: () => void; expanded: boolean }) {
  const user = usePortalUser();
  const path = usePathname();
  const partner = user.role === "partner";
  const home = partner ? "Portal de aliados" : "Portal de clientes";
  const current = clientNavItems.find(({ href }) => href !== "/portal" && (path === href || path.startsWith(href + "/")));
  const title = path.startsWith("/portal/quotes/") ? "Cotización" : current?.label;

  return (
    <AppHeader
      home={home}
      section={title && !partner ? "/portal" : undefined}
      title={title ?? home}
      expanded={expanded}
      onToggle={onToggleSidebar}
      actions={partner ? undefined : <><AvisosCliente /><Buscador /></>}
    >
      <UserMenu
        name={user.name || user.full_name || user.email}
        role={user.role}
        profile={partner ? undefined : "/portal/profile"}
        photo={user.avatar_url}
      />
    </AppHeader>
  );
}
