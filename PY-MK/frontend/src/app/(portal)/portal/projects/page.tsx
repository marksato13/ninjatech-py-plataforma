"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";

import { getProjects } from "@/lib/api";
import { getAllianceProjects } from "@/lib/api/alliances";
import { QK } from "@/lib/query-keys";
import { MyServices } from "@/components/servicios/mis-servicios";
import { Goal } from "@/components/dashboard/inicio/goal";
import { Breakdown, PersonalChart, QueryNotice } from "@/components/dashboard/inicio/personal-chart";
import { PortalAccess } from "@/components/dashboard/inicio/personal-portal";
import { ProyectoResumen } from "@/components/portal/proyecto-resumen";
import { coincide, FiltroLista, SinResultados, useFiltroUrl, type OpcionEstado } from "@/components/portal/filtro-lista";
import s from "@/components/portal/portal.module.css";

const CERRADOS = new Set(["closed", "completed", "cancelled", "canceled"]);

export default function PortalProjectsPage() {
  return (
    <PortalAccess path="/portal/projects">
      {(user, visible) => user.role === "partner"
        ? <AllianceProjects viewerId={user.id} />
        : <Suspense fallback={<p role="status">Cargando proyectos…</p>}>
          <ClientProjects viewerId={user.id} services={visible.includes("/portal/services")} />
        </Suspense>}
    </PortalAccess>
  );
}

function validCount(count?: number): count is number {
  return count !== undefined && Number.isSafeInteger(count) && count >= 0;
}

function AllianceProjects({ viewerId }: { viewerId: number }) {
  const projects = useQuery({
    queryKey: QK.allianceProjects(viewerId),
    queryFn: ({ signal }) => getAllianceProjects(signal),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
  });
  const entries = projects.isSuccess ? projects.data : undefined;
  const delivered = entries?.every(project => validCount(project.own_deliveries_count))
    ? entries.filter(project => project.own_deliveries_count).length
    : undefined;

  return (
    <section className="page-stack">
      <header className={s.saludo}><h2>Mis proyectos</h2></header>
      <QueryNotice name="el listado de proyectos" query={projects} />
      {entries && (entries.length ? (
        <PersonalChart title="Entregas por proyecto">
          {entries.map(({ id, name, assignments_count: assignments, own_deliveries_count: own, shared_deliveries_count: shared }) => {
            const available = validCount(own) && validCount(shared);
            return (
              <Breakdown key={id} label={name} href={`/portal/projects/${id}`}
                detail={validCount(assignments)
                  ? `${assignments} ${assignments === 1 ? "asignación" : "asignaciones"}`
                  : "Asignaciones sin confirmar"}
                empty={available ? "Sin entregas registradas." : "Conteo de entregas no disponible."}
                groups={available ? [
                  { label: "Propias", count: own, tone: "primary" },
                  { label: "Compartidas por otros", count: shared, tone: "muted" },
                ] : undefined} />
            );
          })}
        </PersonalChart>
      ) : <p className={s.vacio}>No tienes proyectos asignados.</p>)}
      <MyServices viewerId={viewerId} />
      <Goal metric="partner" label="Proyectos con al menos una entrega propia" value={delivered} direction="min" />
    </section>
  );
}

// D-28: el mismo modelo de filtro que Tickets y Trabajos.
const ESTADOS: OpcionEstado[] = [
  { valor: "", texto: "Todos" }, { valor: "en-curso", texto: "En curso" }, { valor: "terminados", texto: "Terminados" },
];

function ClientProjects({ viewerId, services }: { viewerId: number; services: boolean }) {
  const filtro = useFiltroUrl();
  const projects = useQuery({
    queryKey: [...QK.projects(), "client", viewerId],
    queryFn: getProjects,
    gcTime: 0,
    retry: false,
  });
  if (!projects.isSuccess) return <QueryNotice name="el listado de proyectos" query={projects} />;
  const items = projects.data;
  const visibles = items.filter((p) => coincide([p.name, p.description], filtro.q));
  const enCurso = filtro.estado === "terminados" ? [] : visibles.filter((p) => !CERRADOS.has(p.status.toLowerCase()));
  const cerrados = filtro.estado === "en-curso" ? [] : visibles.filter((p) => CERRADOS.has(p.status.toLowerCase()));

  return (
    <section className="page-stack">
      <header className={s.saludo}>
        <h2>Proyectos</h2>
        <p>Toca un proyecto para ver su recorrido completo, el equipo y los avances.</p>
      </header>

      {items.length === 0 ? (
        <div className={s.vacio}>
          <strong>Todavía no tienes proyectos.</strong>
          <span>Cuando una solicitud de servicio se convierta en proyecto, aparecerá aquí con su avance.</span>
          {services && <Link className="button button-primary button-sm" href="/portal/services">
            Ver servicios
          </Link>}
        </div>
      ) : (
        <>
          <FiltroLista filtro={filtro} opciones={ESTADOS} buscarEn="Buscar proyectos por nombre o descripción"
            total={enCurso.length + cerrados.length} nombre={["proyecto", "proyectos"]} />
          {enCurso.length + cerrados.length === 0 && <SinResultados onLimpiar={filtro.limpiar} />}
          {enCurso.length > 0 ? (
            <section className={s.bloque} aria-labelledby="en-curso">
              <div className={s.bloqueTitulo}>
                <h3 id="en-curso">En curso</h3>
              </div>
              {enCurso.map((p) => <ProyectoResumen key={p.id} proyecto={p} />)}
            </section>
          ) : null}
          {cerrados.length > 0 ? (
            <section className={s.bloque} aria-labelledby="terminados">
              <div className={s.bloqueTitulo}>
                <h3 id="terminados">Terminados</h3>
              </div>
              {cerrados.map((p) => <ProyectoResumen key={p.id} proyecto={p} />)}
            </section>
          ) : null}
        </>
      )}
    </section>
  );
}
