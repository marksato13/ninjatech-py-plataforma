"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { Adjuntos } from "@/components/postulaciones/adjuntos";
import { CambiarEstado } from "@/components/postulaciones/cambiar-estado";
import { useFicha } from "@/components/postulaciones/ficha";
import { Historial } from "@/components/postulaciones/historial";
import { Notas } from "@/components/postulaciones/notas";
import { Resumen } from "@/components/postulaciones/resumen";
import { Revisiones } from "@/components/postulaciones/revisiones";
import { Revisores } from "@/components/postulaciones/revisores";
import { textoEstado } from "@/components/postulaciones/textos";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { getStatusBadgeClass } from "@/lib/role-utils";

export default function ApplicationDetailPage() {
  // Otra postulación es otra ficha: sin la clave heredaría los borradores de la anterior.
  const id = Number(useParams()?.applicationId);
  return <FichaPostulacion key={id} id={id} />;
}

function FichaPostulacion({ id }: { id: number }) {
  const { consulta, ficha, refrescar } = useFicha(id);
  const [activa, setActiva] = useState("resumen");
  const sesion = useMemo(() => getStoredUser(), []);
  const esAdmin = sesion ? isAdminRole(sesion.role) : false;

  if (consulta.isLoading) return <LoadingState>Cargando postulación…</LoadingState>;
  if (!ficha) {
    return (
      <ErrorState onRetry={consulta.error ? () => void consulta.refetch() : undefined} retrying={consulta.isFetching}>
        {consulta.error?.message ?? "Postulación no encontrada"}
      </ErrorState>
    );
  }

  const { application } = ficha;
  const pieza = { ficha, refrescar };
  const pestanas: [string, string, ReactNode][] = [
    ["resumen", "Resumen", (
      <>
        <Resumen ficha={ficha} />
        <Revisores {...pieza} puedeAsignar={esAdmin} />
        {esAdmin ? <CambiarEstado {...pieza} /> : <p className="form-status">Solo administración puede cambiar el estado.</p>}
      </>
    )],
    ["revisiones", "Revisiones", <Revisiones key="revisiones" {...pieza} />],
    ["notas", "Notas", <Notas key="notas" {...pieza} />],
    ["adjuntos", "Adjuntos", <Adjuntos key="adjuntos" {...pieza} />],
    ["historial", "Historial", <Historial key="historial" ficha={ficha} />],
  ];

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Postulación</p>
          <h2>{application.full_name}</h2>
        </div>
        <div className="panel-actions">
          <Link className="button button-ghost" href="/dashboard/applications">Volver</Link>
          <span className={`badge ${getStatusBadgeClass(application.status)}`}>{textoEstado(application.status)}</span>
        </div>
      </div>

      {consulta.isError ? (
        <ErrorState onRetry={() => void consulta.refetch()} retrying={consulta.isFetching}>
          No se pudo actualizar la ficha. Ves los últimos datos recibidos.
        </ErrorState>
      ) : null}

      <div className="tab-list">
        {pestanas.map(([clave, nombre]) => (
          <button key={clave} className={`tab ${activa === clave ? "tab-active" : ""}`} type="button"
            aria-pressed={activa === clave} onClick={() => setActiva(clave)}>
            {nombre}
          </button>
        ))}
      </div>

      {/* Se ocultan sin desmontar: cambiar de pestaña no borra lo que se estaba escribiendo. */}
      {pestanas.map(([clave, , contenido]) => (
        <div key={clave} hidden={activa !== clave}>
          <article className="panel">{contenido}</article>
        </div>
      ))}
    </section>
  );
}
