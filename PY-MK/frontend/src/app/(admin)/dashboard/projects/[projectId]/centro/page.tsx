"use client";

import Link from "next/link";
import { getStoredUser } from "@/lib/auth";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";

import { ProjectIssues } from "@/components/tracking/project-issues";
import { TeamProjectIssues } from "@/components/tracking/team-project-issues";
import { ProjectEstimate } from "@/components/tracking/project-estimate";
import { HitosDePago } from "@/components/tracking/hitos-de-pago";
import { SeguimientoVista } from "@/components/tracking/seguimiento-vista";
import { getRequisitos, type EstadoVersion } from "@/lib/api/requisitos";
import { QK } from "@/lib/query-keys";

const ESTADO: Record<EstadoVersion, { label: string; badge: string }> = {
  borrador: { label: "Borrador", badge: "badge-draft" },
  enviado: { label: "Esperando respuesta", badge: "badge-pending" },
  aprobado: { label: "Aprobada", badge: "badge-approved" },
  observado: { label: "Observada", badge: "badge-rejected" },
};

function EstadoRequisitos({ projectId }: { projectId: number }) {
  const { data, isPending, isError } = useQuery({
    queryKey: QK.levantamiento(projectId),
    queryFn: () => getRequisitos(projectId),
  });
  const latest = data?.versions[0];
  const status = latest ? ESTADO[latest.status] : null;
  const previousApproval = data?.approved_number;

  return (
    <section className="panel tracking-section" aria-labelledby="estado-requisitos">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 id="estado-requisitos">Estado de requisitos</h3>
        <Link className="button button-ghost" href={`/dashboard/projects/${projectId}?tab=requirements`}>
          Ver requisitos
        </Link>
      </div>
      {isPending ? (
        <p className="muted-small" role="status">Cargando estado de requisitos…</p>
      ) : isError ? (
        <p className="muted-small" role="alert">No pudimos cargar el estado de requisitos.</p>
      ) : latest && status ? (
        <>
          <p className="tracking-inline">
            <strong>Última versión v{latest.number}</strong>
            <span className={`badge ${status.badge}`}>{status.label}</span>
          </p>
          {previousApproval != null && previousApproval < latest.number && (
            <p className="muted-small">Aprobación anterior · v{previousApproval}</p>
          )}
        </>
      ) : (
        <p className="muted-small">Aún no hay versiones de requisitos.</p>
      )}
    </section>
  );
}

/** Lo que ve el especialista: lo mismo que el cliente, más el centro de mando para alimentarlo. */
export default function CentroDelProyectoPage() {
  return (
    <Suspense fallback={<div role="status">Preparando el proyecto…</div>}>
      <ProjectCenter />
    </Suspense>
  );
}

function ProjectCenter() {
  const params = useParams();
  const { nivelDeRuta } = useMiAcceso();
  const role = getStoredUser()?.role;
  const canReadPayments = role === "admin" || role === "super_admin";
  const taskAccess = nivelDeRuta("/dashboard/mis-tareas");
  const canReadTasks = taskAccess === "read" || taskAccess === "write";
  const section = useSearchParams().get("seccion");
  const id = Number(params?.projectId);

  if (!Number.isFinite(id) || id <= 0) return <div className="state-panel">Proyecto no válido.</div>;

  return (
    <section className="page-stack [&_.input]:min-h-11 [&_.button]:min-h-11 [&_.button]:min-w-11
      [&_.button]:[transition:transform_120ms_ease-out] motion-reduce:[&_.button]:[transition:none]">
      <header className="section-heading !items-center !border-0 !bg-transparent !p-0 !shadow-none">
        <div><h2>Centro de mando</h2></div>
        <nav className="panel-actions" aria-label="Navegación del proyecto">
          <Link className="button button-ghost" href={`/dashboard/projects/${id}`}>Detalle del proyecto</Link>
          <Link className="button button-ghost" href="/dashboard/projects">Volver a proyectos</Link>
        </nav>
      </header>
      <SeguimientoVista key={id} proyectoId={id} modo="equipo"
        readOnly={nivelDeRuta(`/dashboard/projects/${id}`) !== "write"}
        section={section === "inbox" || section === "alianzas" || section === "resumen" ? section : undefined}
        teamSummary={({ canManageTeam, hasRepository }) => (
          <>
            <EstadoRequisitos projectId={id} />
            {canReadTasks && <ProjectIssues key={id} projectId={id} />}
            {canReadTasks && canManageTeam && <TeamProjectIssues projectId={id} hasRepository={hasRepository} />}
          </>
        )} />
      <ProjectEstimate key={`cost-${id}`} projectId={id} />
      {canReadPayments && <HitosDePago projectId={id} />}
    </section>
  );
}
