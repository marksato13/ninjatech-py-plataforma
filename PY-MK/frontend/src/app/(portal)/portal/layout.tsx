"use client";

import { useSidebar } from "@/components/dashboard/use-sidebar";
import type { ReactNode } from "react";

import { PortalGuard, usePortalUser } from "@/components/dashboard/portal-guard";
import { PortalHeader } from "@/components/dashboard/portal-header";
import { PortalSidebar } from "@/components/dashboard/portal-sidebar";
import { RequiereEmpresa } from "@/components/portal/requiere-empresa";
import { KuroHelper } from "@/components/ui/kuro-helper";

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <PortalGuard><PortalWorkspace>{children}</PortalWorkspace></PortalGuard>;
}

function PortalWorkspace({ children }: { children: ReactNode }) {
  const user = usePortalUser();
  const sidebar = useSidebar();

  return (
    <div className={`admin-shell portal-shell-layout ${sidebar.collapsed ? "sidebar-collapsed" : ""}`}>
      <a className="skip-link" href="#workspace-content">Saltar al contenido</a>
      <PortalSidebar
        isOpen={sidebar.open}
        isCollapsed={sidebar.collapsed}
        onClose={sidebar.close}
      />
      <div className={`sidebar-overlay ${sidebar.open ? "sidebar-overlay--visible" : ""}`} onClick={sidebar.close} />
      <section className="workspace portal-workspace" inert={sidebar.open}>
        <PortalHeader onToggleSidebar={sidebar.toggle} expanded={sidebar.expanded} />
        <main id="workspace-content" tabIndex={-1} className="workspace-content">
          <RequiereEmpresa>{children}</RequiereEmpresa>
        </main>
      </section>
      {user.role === "client" && <KuroHelper />}
    </div>
  );
}
