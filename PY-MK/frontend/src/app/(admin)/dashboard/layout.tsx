"use client";

import { useSidebar } from "@/components/dashboard/use-sidebar";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { CommercialGuard } from "@/components/commercial/access";
import { AvisoSinLineas } from "@/components/dashboard/aviso-sin-lineas";
import { DashboardGuard } from "@/components/dashboard/dashboard-guard";
import { PestanasSeccion } from "@/components/dashboard/pestanas-seccion";
import { RutaPermitida } from "@/components/dashboard/ruta-permitida";
import { Sidebar } from "@/components/dashboard/sidebar";
import { Topbar } from "@/components/dashboard/topbar";
import { Latido } from "@/components/oficina/latido";
import { getMe } from "@/lib/api";
import { getStoredToken } from "@/lib/auth";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const sidebar = useSidebar();
  const [topbarUser, setTopbarUser] = useState<{
    name: string;
    role: string;
    email: string;
    avatar_url?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!getStoredToken()) return;
    getMe()
      .then((me) =>
        setTopbarUser({
          name: me.name || me.full_name || me.email,
          role: me.role,
          email: me.email,
          avatar_url: me.avatar_url,
        }),
      )
      .catch(() => setTopbarUser(null));
  }, []);

  return (
    <DashboardGuard>
      {/* No dibuja nada: avisa a la oficina de que esta persona está y en qué
          pantalla, para que su estado no dependa de que se acuerde de
          cambiarlo a mano. */}
      <Latido />
      <div className={`admin-shell ${sidebar.collapsed ? "sidebar-collapsed" : ""}`}>
        <a className="skip-link" href="#workspace-content">Saltar al contenido</a>
        <Sidebar
          isOpen={sidebar.open}
          isCollapsed={sidebar.collapsed}
          onClose={sidebar.close}
        />
        <div className={`sidebar-overlay ${sidebar.open ? "sidebar-overlay--visible" : ""}`} onClick={sidebar.close} />
        <section className="workspace" inert={sidebar.open}>
          <Topbar user={topbarUser} onMenuClick={sidebar.toggle} expanded={sidebar.expanded} />
          <main id="workspace-content" tabIndex={-1} className="workspace-content">
            <AvisoSinLineas />
            <PestanasSeccion />
            <RutaPermitida>
              <CommercialGuard>{children}</CommercialGuard>
            </RutaPermitida>
          </main>
        </section>
      </div>
    </DashboardGuard>
  );
}
