"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { AccesoConsola } from "@/components/consolas/acceso-consola";
import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import { ConMarca } from "@/components/ui/marca-icono";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { clasificarFallo } from "@/components/ordenes/estado-detalle";
import { DashboardUser, DeviceItem, getDevices, getIntegration, getSecurityReviews, getUsers, IntegrationItem, SecurityReviewItem } from "@/lib/api";
import { estadoConsola } from "@/lib/consolas";
import { QK } from "@/lib/query-keys";

import { EdicionConsola } from "./edicion";
import { EquiposConsola } from "./equipos";
import { AvisoRevision, Indicadores } from "./resumen";
import { RevisionesConsola } from "./revisiones";

type Props = {
  integrationId: number;
  /** El servidor solo deja editar la consola y listar el equipo a administración. */
  esAdmin: boolean;
};

/**
 * Ficha de una consola: resumen, equipos, revisiones y su configuración con responsable.
 * Cada bloque tiene su propia consulta: si uno cae, los demás siguen a la vista y él
 * ofrece reintentar, sin mostrar ceros que parezcan una medición.
 */
export function FichaConsola({ integrationId, esAdmin }: Props) {
  const queryClient = useQueryClient();
  const activa = Number.isFinite(integrationId) && integrationId > 0;

  const consola = useQuery<IntegrationItem>({
    queryKey: QK.integration(integrationId),
    queryFn: () => getIntegration(integrationId),
    enabled: activa,
  });
  const equipos = useQuery<DeviceItem[]>({
    queryKey: QK.devices({ integration_id: integrationId }),
    queryFn: () => getDevices({ integration_id: integrationId }),
    enabled: activa,
  });
  const revisiones = useQuery<SecurityReviewItem[]>({
    queryKey: QK.reviews({ integration_id: integrationId }),
    queryFn: () => getSecurityReviews({ integration_id: integrationId }),
    enabled: activa,
  });
  const usuarios = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
    enabled: activa && esAdmin,
  });

  if (!activa) return <ErrorState>La dirección no corresponde a ninguna consola.</ErrorState>;
  if (consola.isLoading) return <LoadingState>Cargando consola…</LoadingState>;
  if (consola.isError || !consola.data) {
    const fallo = consola.isError ? clasificarFallo(consola.error) : "no-encontrado";
    if (fallo === "conexion") {
      return <ErrorState onRetry={() => void consola.refetch()} retrying={consola.isFetching}>No se pudo cargar la consola.</ErrorState>;
    }
    return (
      <ErrorState>
        {fallo === "sesion" ? "Tu sesión terminó. Vuelve a entrar para ver la consola." : "No existe esta consola o no tienes acceso a ella."}
      </ErrorState>
    );
  }

  const guardada = consola.data;
  const estado = estadoConsola(guardada);

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <div className="eyebrow">Consola <ConMarca nombre={guardada.connector_type} size={14} /></div>
          <h2>{guardada.name}</h2>
        </div>
        <div className="panel-actions">
          <Link className="button button-ghost" href="/dashboard/integrations">Volver</Link>
          <span className={`badge ${estado.badge}`}>{estado.label}</span>
        </div>
      </div>

      <AvisoSimulado>El estado y los datos recogidos de esta consola son de ejemplo: el conector no la contacta.</AvisoSimulado>
      <AvisoRevision revisiones={revisiones} />
      <Indicadores consola={guardada} equipos={equipos} revisiones={revisiones} />

      {esAdmin ? (
        <>
          <EdicionConsola consola={guardada} usuarios={usuarios} />
          <AccesoConsola consola={guardada} onChange={(nueva) => queryClient.setQueryData(QK.integration(integrationId), nueva)} />
        </>
      ) : null}

      <EquiposConsola equipos={equipos} />
      <RevisionesConsola revisiones={revisiones} usuarios={usuarios.data ?? []} />
    </section>
  );
}
