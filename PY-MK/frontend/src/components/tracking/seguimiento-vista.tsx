"use client";

import { Activity, MessageSquare, Users } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { ProjectAlliances } from "./project-alliances";
import { ProjectInbox } from "./project-inbox";
import { TeamActions } from "./seguimiento/acciones-equipo";
import { UpdateTimeline } from "./seguimiento/avances";
import { ProjectDevices } from "./seguimiento/equipos";
import { PhasePath } from "./seguimiento/etapas";
import { githubProgressKey, githubStatus, projectProgress, readGitHubProgress } from "./seguimiento/github";
import { ProjectSummary } from "./seguimiento/resumen";
import { CurrentWork } from "./seguimiento/trabajo";
import "./seguimiento/seguimiento.css";

import { getSeguimiento } from "@/lib/api/tracking";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

const POLL_MS = 15_000;
const GITHUB_REFRESH_MS = 60_000;

const centerLinks = [
  { value: "resumen", label: "Resumen", icon: Activity },
  { value: "alianzas", label: "Alianzas", icon: Users },
  { value: "inbox", label: "Inbox", icon: MessageSquare },
] as const;

export function SeguimientoVista({
  proyectoId,
  modo,
  teamSummary,
  readOnly = false,
  section,
}: {
  proyectoId: number;
  modo: "cliente" | "equipo";
  teamSummary?: (access: { canManageTeam: boolean; hasRepository: boolean }) => ReactNode;
  readOnly?: boolean;
  section?: typeof centerLinks[number]["value"];
}) {
  const [now, setNow] = useState(() => Date.now());
  const [preview, setPreview] = useState(false);
  const query = useQuery({
    queryKey: QK.tracking(proyectoId),
    queryFn: () => getSeguimiento(proyectoId),
    refetchInterval: POLL_MS,
  });

  // Un corte no borra lo recibido ni lo que se está escribiendo. Perder el acceso, sí.
  const denied = query.error && query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  const data = denied ? undefined : query.data;
  const viewer = modo === "equipo" && !preview && data?.can_manage
    && data.has_github_repository && data.status !== "completed" ? getStoredUser() : null;
  const linked = Boolean(viewer?.id && isAdminRole(viewer.role));
  const github = useQuery({
    queryKey: githubProgressKey(proyectoId, viewer?.id),
    queryFn: ({ signal }) => readGitHubProgress(proyectoId, signal),
    enabled: linked,
    staleTime: GITHUB_REFRESH_MS,
    refetchInterval: GITHUB_REFRESH_MS,
    retry: false,
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), POLL_MS);
    return () => clearInterval(timer);
  }, []);

  const teamView = modo === "equipo" && !preview && data?.can_manage;
  const admin = teamView && !readOnly && data.can_manage_team === true
    && isAdminRole(getStoredUser()?.role ?? "");
  const active = teamView && (section !== "alianzas" || admin) ? section : undefined;

  useEffect(() => {
    if (!active) return;
    const target = document.getElementById(`centro-${active}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, [active, proyectoId]);

  if (query.isLoading) return <div className="state-panel">Preparando el recorrido…</div>;
  if (!data) {
    return <div className="state-panel" role="alert">No pudimos cargar este proyecto. Puede que ya no exista o que no tengas acceso.</div>;
  }

  const githubDenied = github.isError && github.error instanceof ApiError && [401, 403, 404, 422].includes(github.error.status);
  const progress = linked && !githubDenied ? github.data : undefined;
  const view = projectProgress(data, progress);
  const unknown = linked && !view.tasks_total && !view.progress_percent && view.phases.every((phase) => phase.source === "linea");
  const canManage = modo === "equipo" && view.can_manage;
  const showActions = canManage && !preview;
  const hasDevices = view.devices.length > 0;
  const updates = preview ? view.updates.filter((update) => update.visible_to_client) : view.updates;

  const overview = (
    <Fragment key="resumen">
      <ProjectSummary view={view} now={now} linked={linked} unknown={unknown} canManage={canManage}
        preview={preview} onPreview={() => setPreview((value) => !value)} />

      <PhasePath phases={view.phases} github={progress} linked={linked} />
      {linked && (
        <div className="tracking-inline muted-small">
          <span role="status">
            {github.isFetching ? "Consultando hitos de GitHub…" : githubStatus(github.error, progress, github.dataUpdatedAt, now)}
          </span>
          <button className="button button-ghost" type="button" disabled={github.isFetching}
            onClick={() => void github.refetch()}>{github.isError ? "Reintentar" : "Actualizar hitos"}</button>
        </div>
      )}

      {showActions && teamSummary?.({
        canManageTeam: view.can_manage_team === true,
        hasRepository: view.has_github_repository === true,
      })}
    </Fragment>
  );
  // En la vista previa se ocultan sin desmontarlas: así no se pierde un borrador.
  const alliances = (
    <div key={`alianzas-${view.id}`} id="centro-alianzas" tabIndex={-1} hidden={preview}
      className="min-w-0 scroll-mt-24 empty:hidden" role="group" aria-label="Alianzas">
      <ProjectAlliances projectId={view.id} team={modo === "equipo"} readOnly={!admin} />
    </div>
  );
  const inbox = (
    <div key={`inbox-${view.id}`} id="centro-inbox" tabIndex={-1} hidden={preview}
      className="min-w-0 scroll-mt-24" role="group" aria-label="Inbox">
      <ProjectInbox projectId={view.id} team={canManage} hasClient={view.has_client} readOnly={readOnly} />
    </div>
  );
  // Una sección por encima de las otras evita saltos mientras llegan los datos.
  // Las claves estables mantienen el borrador al cambiar de sección.
  const sections = active === "inbox" ? [inbox, overview, alliances]
    : active === "alianzas" ? [alliances, overview, inbox] : [overview, alliances, inbox];
  return (
    <div className="tracking-view">
      {query.isError && (
        <div className="tracking-inline" role="alert">
          <span>No se pudo actualizar. Se muestra lo último que se recibió.</span>
          <button className="button button-ghost" type="button" disabled={query.isFetching}
            onClick={() => void query.refetch()}>Reintentar</button>
        </div>
      )}
      {showActions && (
        <nav aria-label="Secciones del centro de mando" className="flex flex-wrap gap-2">
          {centerLinks.map(({ value, label, icon: Icon }) => (
            (value !== "alianzas" || admin) && (
              <Link key={value} href={`/dashboard/projects/${view.id}/centro?seccion=${value}`}
                scroll={false} prefetch={false}
                aria-current={(active ?? "resumen") === value ? "location" : undefined}
                className="button button-ghost gap-2 aria-[current=location]:border-[var(--primary)]">
                <Icon size={16} aria-hidden="true" />{label}
              </Link>
            )
          ))}
        </nav>
      )}
      {sections}

      <div className={`tracking-columns${showActions || hasDevices ? " tracking-columns--split" : ""}`}>
        <CurrentWork view={view} />
        {(canManage || hasDevices) && (
          <div className="tracking-work" hidden={preview && !hasDevices}>
            {canManage && !readOnly && (
              <div hidden={preview}><TeamActions key={view.id} view={view} now={now} /></div>
            )}
            {hasDevices && <ProjectDevices devices={view.devices} />}
          </div>
        )}
      </div>

      <UpdateTimeline updates={updates} now={now} />
    </div>
  );
}
