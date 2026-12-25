"use client";

import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BriefcaseBusiness, ChartNoAxesCombined, Code2, FolderKanban, ShieldCheck } from "lucide-react";

import { getMiAcceso, getMisMenus, type AuthUser } from "@/lib/api";
import { NOMBRE_MODO, useModo, type Modo } from "@/lib/modo";
import { QK } from "@/lib/query-keys";

import { Actividad } from "./inicio/actividad";
import { Atencion } from "./inicio/atencion";
import { Embudo } from "./inicio/embudo";
import { fechaLarga, nombreDeUsuario, saludoSegunHora } from "./inicio/formato";
import {
  type Access, type View, VIEW_NAMES, deliveryDates, isNew, isUrgent, managementAccess, todayInLima,
} from "./inicio/gestion";
import { Goal } from "./inicio/goal";
import { Panorama } from "./inicio/panorama";
import { PrimerosPasos, type Paso } from "./inicio/primeros-pasos";
import { type Management, useManagement } from "./inicio/use-management";
import { VistaDev, VistaSec } from "./inicio/vista-linea";
import styles from "./inicio/inicio.module.css";

const ICONS = {
  direction: ChartNoAxesCombined, sales: BriefcaseBusiness, operations: FolderKanban, dev: Code2, sec: ShieldCheck,
};

export function DashboardShell({ viewer }: { viewer: AuthUser }) {
  const mode = useModo();
  const menus = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000 });
  const supervisor = viewer.role === "super_admin";
  const permissions = useQuery({
    queryKey: QK.myAccess(), queryFn: getMiAcceso, enabled: !supervisor, staleTime: 60_000, retry: false,
  });
  const [selection, setSelection] = useState<View | null>(null);
  const group = useId();

  if (menus.isError || (!supervisor && permissions.isError)) return (
    <div className="state-panel state-error" role="alert">
      <p>No se pudieron cargar los accesos.</p>
      <button type="button" className="button button-secondary" onClick={() => {
        if (menus.isError) void menus.refetch();
        if (!supervisor && permissions.isError) void permissions.refetch();
      }}>Reintentar</button>
    </div>
  );
  if (!menus.data || (!supervisor && !permissions.data)) return <p role="status">Cargando tus vistas…</p>;

  if (!supervisor && permissions.data?.role !== viewer.role) {
    return <p role="alert">Los permisos de tu perfil cambiaron. Vuelve a cargar la página.</p>;
  }
  const access = managementAccess(viewer.role, menus.data,
    (path) => supervisor ? "write" : permissions.data?.menus[path], mode);
  // Con las dos familias, la línea se elige arriba (Todo, Ninja Sec, Ninja Dev) y no se repite aquí.
  const areas = access.views.filter((v) => v !== "dev" && v !== "sec");
  const views = menus.data.families.length > 1 && areas.length ? areas : access.views;
  const view = selection && views.includes(selection) ? selection
    : access.preferred && views.includes(access.preferred) ? access.preferred : views[0];
  if (!view) return <p className="state-panel" role="status">Aún no tienes módulos visibles en esta vista.</p>;
  const now = new Date();
  const name = nombreDeUsuario(viewer.full_name ?? viewer.name);

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div>
          <h2 className={styles.greeting} suppressHydrationWarning>
            {saludoSegunHora(now)}{name ? `, ${name}` : ""}
          </h2>
          <p className={styles.date} suppressHydrationWarning>
            {fechaLarga(now)}{mode !== "todo" ? ` · ${NOMBRE_MODO[mode]}` : ""}
          </p>
        </div>
        {views.length > 1 ? <fieldset className={styles.views}>
          <legend className="sr-only">Vista de gestión</legend>
          {views.map((key) => {
            const Icon = ICONS[key];
            return (
              <label key={key} data-view={key} data-selected={view === key}>
                <input type="radio" name={group} className="sr-only" checked={view === key}
                  value={key} onChange={() => setSelection(key)} />
                <Icon size={16} aria-hidden="true" />
                {VIEW_NAMES[key]}
              </label>
            );
          })}
        </fieldset> : null}
      </header>
      <ManagementBoard key={`${viewer.id}-${mode}-${view}`} viewer={viewer.id} access={access}
        view={view} mode={mode} today={todayInLima(now)} />
    </div>
  );
}

function ManagementBoard({ viewer, access, view, mode, today }: {
  viewer: number; access: Access; view: View; mode: Modo; today: number;
}) {
  const board = useManagement(viewer, access, view, mode);
  const { dev, sec, audit, setup } = board;
  return (
    <>
      <Embudo board={board} mode={mode} />
      {board.limitation ? <p className={styles.notice}>{board.limitation}</p> : null}
      <ManagementGoal view={view} board={board} today={today} />
      <Panorama board={board} view={view} today={today} />
      <div className={styles.columns}>
        <Atencion board={board} mode={mode} today={today} />
        {dev && !sec ? <VistaDev dev={dev} today={today} mode={mode} /> : null}
        {sec && !dev ? <VistaSec sec={sec} mode={mode} /> : null}
        {audit ? <Actividad eventos={audit.data ?? []} cargando={!audit.data && !audit.error} error={audit.error} /> : null}
      </div>
      {sec && dev ? (
        <div className={styles.columns}>
          <VistaDev dev={dev} today={today} mode={mode} />
          <VistaSec sec={sec} mode={mode} />
        </div>
      ) : null}
      {setup ? <SetupChecklist setup={setup} /> : null}
    </>
  );
}

function ManagementGoal({ view, board, today }: { view: View; board: Management; today: number }) {
  const { tickets, projects, leads, requests, sec } = board;
  if (view === "direction" && tickets) return (
    <Goal metric="direction" label="Tickets abiertos de prioridad alta o crítica"
      value={tickets.data?.filter(isUrgent).length} direction="max" />
  );
  if (view === "sales" && leads && requests) return (
    <Goal metric="sales" label="Leads y solicitudes sin atender"
      value={leads.data && requests.data ? leads.data.filter(isNew).length + requests.data.filter(isNew).length : undefined}
      direction="max" />
  );
  if (view === "operations" && projects) return (
    <Goal metric="operations" label="Proyectos vencidos"
      value={projects.data ? deliveryDates(projects.data, today).overdue.length : undefined} direction="max" />
  );
  if (view === "dev" && tickets) return (
    <Goal metric="dev" label="Tickets de desarrollo sin asignar"
      value={tickets.data?.filter((t) => !t.assigned_to).length} direction="max" />
  );
  if (view === "sec" && sec?.risks) return (
    <Goal metric="sec" label="Riesgos altos o críticos abiertos"
      value={sec.risks.data?.length} direction="max" />
  );
  return null;
}

function SetupChecklist({ setup }: { setup: NonNullable<Management["setup"]> }) {
  const { areas, services, clients, projects, collaborators } = setup;
  if (!areas?.data || !services?.data || !clients?.data || !projects?.data || !collaborators?.data) return null;
  const steps: Paso[] = [
    { clave: "areas", titulo: "Áreas activas", como: "Configuración › Áreas", href: "/dashboard/settings", hecho: areas.data.some((a) => a.is_active) },
    { clave: "servicios", titulo: "Servicios publicados", como: "Servicios › Nuevo servicio", href: "/dashboard/services", hecho: services.data.some((s) => s.active) },
    { clave: "colaborador", titulo: "Primer carnalito", como: "Carnalitos › Nuevo carnalito", href: "/dashboard/collaborators", hecho: collaborators.data.length > 0 },
    { clave: "cliente", titulo: "Primer cliente", como: "Clientes › Nuevo, o convierte un lead", href: "/dashboard/clients", hecho: clients.data.length > 0 },
    { clave: "proyecto", titulo: "Primer proyecto", como: "Proyectos › Nuevo proyecto", href: "/dashboard/projects", hecho: projects.data.length > 0 },
  ];
  return steps.some((step) => !step.hecho) ? <PrimerosPasos pasos={steps} /> : null;
}
