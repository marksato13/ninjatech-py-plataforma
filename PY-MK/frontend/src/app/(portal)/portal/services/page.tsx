"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Package } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ServiceCard } from "@/components/ui/service-card";

import { createServiceRequest, getMe, getServiceRequests, getServices, ServiceItem, ServiceRequestItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { claseSolicitud, estadoSolicitud, fecha } from "@/components/portal/etiquetas";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { esRechazoDeSesion, SessionExpiredError } from "@/lib/session-expired";
import styles from "./services.module.css";

const rechazo = (error: unknown) => error instanceof SessionExpiredError || esRechazoDeSesion(error);

export default function PortalServicesPage() {
  const [requestOpen, setRequestOpen] = useState(false);
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [formMessage, setFormMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  // El catálogo y las solicitudes fallan por separado: uno no arrastra al otro.
  const { data: services = [], isLoading, isFetching, error, refetch } = useQuery<ServiceItem[]>({
    queryKey: QK.services(),
    queryFn: getServices,
  });

  const solicitudes = useQuery<ServiceRequestItem[]>({
    queryKey: QK.serviceRequests(),
    queryFn: getServiceRequests,
  });
  const myRequests = solicitudes.data ?? [];

  const serviceMap = new Map(services.map((s) => [s.id, s.title]));

  // Lo escrito para un servicio se conserva al cerrar y volver a abrirlo.
  function openRequest(service: ServiceItem) {
    if (selectedService?.id !== service.id) setFormMessage("");
    setSelectedService(service);
    setRequestOpen(true);
  }

  async function handleRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedService) return;
    setSaving(true);
    try {
      const me = await getMe();
      await createServiceRequest({
        service_id: selectedService.id,
        requester_name: me.name || me.full_name || me.email,
        requester_email: me.email,
        message: formMessage.trim() || null,
      });
      notifySuccess("Solicitud enviada", "Te contactaremos a la brevedad.");
      await queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      setRequestOpen(false);
      setFormMessage("");
    } catch (err) {
      notifyError("No se pudo enviar la solicitud", err instanceof Error ? err.message : "");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Servicios</h2>
        </div>
        {isLoading || error ? null : (
          <span className={styles.contador}>
            {services.length} servicio{services.length !== 1 ? "s" : ""} disponible{services.length !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      <article className="panel">
        <div className="panel-head">
          <div><h3>Mis solicitudes</h3></div>
          {solicitudes.isSuccess && myRequests.length > 0 && (
            <span className={styles.cuenta}>{myRequests.length} solicitud{myRequests.length !== 1 ? "es" : ""}</span>
          )}
        </div>
        {solicitudes.isError ? (
          <ErrorState onRetry={rechazo(solicitudes.error) ? undefined : () => void solicitudes.refetch()} retrying={solicitudes.isFetching}>
            No se pudieron cargar tus solicitudes. El catálogo sigue disponible.
          </ErrorState>
        ) : solicitudes.isLoading ? (
          <LoadingState>Cargando tus solicitudes…</LoadingState>
        ) : myRequests.length === 0 ? (
          <p className={`muted-small ${styles.vacio}`}>Aún no has pedido ningún servicio. Elige uno del catálogo para pedir una cotización.</p>
        ) : (
          <div className="table-like">
            <div className="table-row table-head !grid-cols-[minmax(0,1fr)_200px_140px] max-[700px]:!grid-cols-[minmax(0,1fr)] max-[700px]:!hidden">
              <span>Servicio</span>
              <span>Estado</span>
              <span>Fecha</span>
            </div>
            {myRequests.map((req) => (
              <div className="table-row !grid-cols-[minmax(0,1fr)_200px_140px] max-[700px]:!grid-cols-[minmax(0,1fr)] [overflow-wrap:anywhere]" key={req.id}>
                <span>{serviceMap.get(req.service_id) || `Servicio #${req.service_id}`}</span>
                <span><span className={`badge ${claseSolicitud(req.status, req.project_id)}`}>{estadoSolicitud(req.status, req.project_id)}</span></span>
                <span className={styles.fecha}>{fecha(req.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </article>

      {error ? (
        <ErrorState onRetry={rechazo(error) ? undefined : () => void refetch()} retrying={isFetching}>No se pudo cargar el catálogo de servicios.</ErrorState>
      ) : isLoading ? (
        <Skeleton label="Cargando servicios" />
      ) : services.length === 0 ? (
        <EmptyState icon={Package} title="Sin servicios disponibles" description="Aquí podrás solicitar una cotización cuando se publique el catálogo." />
      ) : (
        <div className="card-grid">
          {services.map((service) => (
            <ServiceCard key={service.id} service={service}>
              <Button onClick={() => openRequest(service)}>Solicitar cotización</Button>
            </ServiceCard>
          ))}
        </div>
      )}

      <Modal
        isOpen={requestOpen && !!selectedService}
        title={`Solicitar: ${selectedService?.title ?? ""}`}
        onClose={() => { if (!saving) setRequestOpen(false); }}
      >
        <form className="entity-form" onSubmit={handleRequest}>
          <p className={styles.resumen}>
            {selectedService?.summary || selectedService?.description || "Completa los datos para solicitar este servicio."}
          </p>
          <textarea
            aria-label="Describe tu necesidad o proyecto"
            placeholder="Describe tu necesidad o proyecto (opcional)"
            value={formMessage}
            onChange={(e) => setFormMessage(e.target.value)}
            rows={4}
          />
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={saving}>
              {saving ? "Enviando..." : "Enviar solicitud"}
            </button>
            <button className="button button-ghost" type="button" onClick={() => setRequestOpen(false)} disabled={saving}>
              Cancelar
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
