"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";

import { AvisoSoloLectura } from "@/components/dashboard/aviso-solo-lectura";
import { getMe, getMiAcceso, getMisMenus, type AuthUser, type MiAcceso, type MisMenus } from "@/lib/api";
import { QK } from "@/lib/query-keys";

const sections = {
  leads: "leads", soluciones: "solutions", services: "services", ideas: "ideas",
  clients: "clients", "work-requests": "quotes", quotes: "quotes", cobros: "payments",
} as const;
const paths: Record<string, string> = {
  systems: "sistemas", solutions: "soluciones", quotes: "work-requests", tickets: "support-tickets",
  reviews: "security-reviews", tasks: "mis-tareas", payments: "cobros",
};
// Cobros tiene pantalla propia, pero su permiso es el de Proyectos.
const modules: Record<string, string> = { payments: "projects" };

export function commercialRoute(pathname: string) {
  const [, root, slug] = pathname.split("/");
  return root === "dashboard" && Object.hasOwn(sections, slug)
    ? sections[slug as keyof typeof sections] : null;
}

/** El menú decide la visibilidad. El permiso efectivo limita la acción y la API vuelve a comprobarla. */
export function commercialScope(viewer: AuthUser, menus: MisMenus, permissions?: MiAcceso) {
  const superAdmin = viewer.role === "super_admin";
  const verified = menus.role === viewer.role && (superAdmin || permissions?.role === viewer.role);
  function canRead(code: string) {
    if (!verified || (viewer.role !== "admin" && !superAdmin &&
      !(viewer.role === "collaborator" && ["clients", "projects", "devices", "integrations",
        "systems", "tickets", "reviews"].includes(code)))) return false;
    const path = `/dashboard/${paths[code] ?? code}`;
    if (!menus.staff?.includes(path) || menus.blocked.includes(path)) return false;
    const level = permissions?.modules[modules[code] ?? code];
    return superAdmin || level === "write" || level === "read";
  }
  return {
    viewer, canRead,
    canWrite: (code: string) => canRead(code) && (superAdmin ||
      (viewer.role === "admin" && permissions?.modules[modules[code] ?? code] === "write")),
    has: (capability: string) => verified && (superAdmin || permissions?.capabilities.includes(capability) === true),
  };
}

const CommercialContext = createContext<ReturnType<typeof commercialScope> | null>(null);

export function useCommercialAccess() {
  const access = useContext(CommercialContext);
  if (!access) throw new Error("Falta la validación de acceso a Comercial");
  return access;
}

function Gate({ code, children }: { code: string; children: ReactNode }) {
  const profile = useQuery({ queryKey: QK.me(), queryFn: getMe, retry: false, staleTime: 60_000 });
  const nav = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, retry: false, staleTime: 60_000 });
  const needsAccess = !!profile.data && profile.data.role !== "super_admin";
  const levels = useQuery({ queryKey: QK.myAccess(), queryFn: getMiAcceso,
    enabled: needsAccess, retry: false, staleTime: 60_000 });
  const failed = [profile, nav, ...(needsAccess ? [levels] : [])].filter(q => q.isError);
  if (failed.length) return (
    <div className="state-panel" role="alert">
      <p>No pudimos comprobar tus permisos de Comercial.</p>
      <button className="button button-secondary" type="button"
        onClick={() => failed.forEach(q => void q.refetch())}>Reintentar</button>
    </div>
  );
  if (!profile.data || !nav.data || (needsAccess && !levels.data))
    return <p role="status">Comprobando acceso a Comercial…</p>;
  const access = commercialScope(profile.data, nav.data, levels.data);
  if (!access.canRead(code)) return (
    <div className="state-panel" role="alert">
      <p>Este módulo no está disponible para tu perfil.</p>
      <Link className="button button-secondary" href="/dashboard">Volver al inicio</Link>
    </div>
  );
  return (
    <CommercialContext.Provider value={access}>
      {!access.canWrite(code) && <p className="state-panel" role="status">
        <strong>Solo lectura.</strong> Puedes consultar este módulo. La edición está restringida.
      </p>}
      {children}
    </CommercialContext.Provider>
  );
}

export function CommercialGuard({ children }: { children: ReactNode }) {
  const code = commercialRoute(usePathname());
  return code ? <Gate code={code}>{children}</Gate> : <><AvisoSoloLectura />{children}</>;
}
