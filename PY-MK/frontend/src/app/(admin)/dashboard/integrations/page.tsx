"use client";

import { notFound } from "next/navigation";

import { rutaDisponible } from "@/lib/capsulas";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  collectIntegration,
  deleteIntegration,
  DashboardClient,
  getClients,
  getIntegrations,
  IntegrationItem,
  testIntegrationConnection,
} from "@/lib/api";
import { confirmAction, confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { IntegrationForm } from "@/components/private/integration-form";
import { ConMarca } from "@/components/ui/marca-icono";
import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import { Modal } from "@/components/ui/modal";
import { estadoConsola, fechaCorta, textoLicencia } from "@/lib/consolas";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { Plug } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

export default function DashboardIntegrationsPage() {
  // Esta pantalla pertenece a la capsula "telemetria". Si esta
  // apagada, la ruta no existe: esconder el menu no basta, porque
  // adivinar la URL llega igual. Ver
  // DOCUMENTOS/ESTRATEGIA/10-MODULOS-ACTIVABLES.md
  if (!rutaDisponible("/dashboard/integrations")) notFound();
  const currentUser  = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin      = currentUser?.role === "admin" || isSuperAdmin;
  const canOperate   = isAdmin || currentUser?.role === "collaborator";
  const queryClient  = useQueryClient();
  const [message, setMessage] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const [viewItem, setViewItem] = useState<IntegrationItem | null>(null);

  const [ocupada, setOcupada] = useState<number | null>(null);

  const { data: items = [], isLoading, isFetching, isError, refetch } = useQuery<IntegrationItem[]>({
    queryKey: QK.integrations(),
    queryFn: () => getIntegrations(),
  });

  const { data: clients = [], isError: clientsError } = useQuery<DashboardClient[]>({
    queryKey: QK.clients(),
    queryFn: () => getClients(),
  });

  function clientName(clientId?: number | null) {
    return clients.find((c) => c.id === clientId)?.company_name ?? (clientId && clientsError ? "No se pudo cargar" : "—");
  }

  function load() {
    return queryClient.invalidateQueries({ queryKey: ["integrations"] });
  }

  async function handleTest(item: IntegrationItem) {
    setOcupada(item.id);
    try {
      const result = await testIntegrationConnection({ connector_type: item.connector_type, base_url: item.base_url });
      setMessage(`${item.name}: ${result.reachable ? "la prueba simulada respondió. No se contactó con el equipo." : "el servidor no admite este tipo de conector."}`);
    } catch (err) {
      notifyError("No se pudo probar la consola", err instanceof Error ? err.message : undefined);
    } finally {
      setOcupada(null);
    }
  }

  async function handleCollect(item: IntegrationItem) {
    const ok = await confirmAction({
      title: `¿Recoger datos de "${item.name}"?`,
      text: "El conector es simulado: añade equipos y eventos de ejemplo al inventario del cliente, sin contactar con la consola.",
      confirmText: "Recoger datos de ejemplo",
    });
    if (!ok) return;
    setOcupada(item.id);
    try {
      const result = await collectIntegration(item.id);
      setMessage(`${item.name}: ${result.status === "connected" ? "recogida de datos de ejemplo programada." : "el servidor no admite este tipo de conector."}`);
      await Promise.all([load(), ...["devices", "security-events"].map((clave) => queryClient.invalidateQueries({ queryKey: [clave] }))]);
    } catch (err) {
      notifyError("No se pudieron recoger los datos", err instanceof Error ? err.message : undefined);
    } finally {
      setOcupada(null);
    }
  }

  async function handleDelete(item: IntegrationItem) {
    const confirmed = await confirmDelete({
      title: `¿Eliminar "${item.name}"?`,
      text: "No se puede deshacer. Si la consola tiene revisiones o datos recogidos, el servidor puede rechazarlo.",
    });
    if (!confirmed) return;
    try {
      await deleteIntegration(item.id);
      queryClient.setQueryData(QK.integrations(), (prev?: IntegrationItem[]) =>
        prev ? prev.filter((i) => i.id !== item.id) : []
      );
      notifySuccess("Consola eliminada");
      await load();
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  const visibles = items.filter((item) => !clientFilter || String(item.client_id) === clientFilter);

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Integraciones</h2>
        </div>
        <Link className="button button-secondary" href="/dashboard/integrations/eventos">Ver eventos</Link>
      </div>

      <AvisoSimulado>
        Los conectores de pfSense, FortiGate y Wazuh todavía no contactan equipos. Probar y recoger datos devuelve
        ejemplos fijos. Registra antes el cliente y su inventario.
      </AvisoSimulado>

      {message ? (
        <div className="state-panel flex flex-wrap items-center justify-between gap-3" role="status">
          <span>{message}</span>
          <button className="button button-ghost button-sm" type="button" onClick={() => setMessage("")}>Cerrar aviso</button>
        </div>
      ) : null}

      <div className="split-grid">
        <article className="panel">
          <div className="panel-head">
            <h3>Consolas registradas</h3>
            <div className="panel-actions">
              <select aria-label="Filtrar por cliente" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
                <option value="">Todos los clientes</option>
                {clients.map((c) => <option key={c.id} value={String(c.id)}>{c.company_name}</option>)}
              </select>
            </div>
          </div>
          {clientsError ? <p className="state-error" role="alert">No se pudo cargar la lista de clientes.</p> : null}
          {isLoading ? (
            <LoadingState>Cargando consolas…</LoadingState>
          ) : isError ? (
            <ErrorState onRetry={() => void refetch()} retrying={isFetching}>No se pudieron cargar las consolas.</ErrorState>
          ) : visibles.length === 0 ? (
            <EmptyState icon={Plug} title={items.length === 0 ? "Todavía no hay consolas registradas." : "Este cliente no tiene consolas."} />
          ) : (
            <div className="card-grid">
              {visibles.map((item) => {
                const licencia = textoLicencia(item.license_expires_at);
                const estado = estadoConsola(item);
                return (
                  <article className="card" key={item.id} style={{ borderLeft: `3px solid ${estado.color}` }}>
                    <div className="card-header flex-wrap">
                      <div className="card-title">
                        <strong>{item.name}</strong>
                        <span className="card-subtitle"><ConMarca nombre={item.connector_type} size={14} /></span>
                      </div>
                      <div className="card-badges">
                        <span className={`badge ${estado.badge}`}>{estado.label}</span>
                      </div>
                    </div>
                    <div className="card-meta">
                      <div>
                        <span className="card-label">Cliente</span>
                        <span>{clientName(item.client_id)}</span>
                      </div>
                      <div>
                        <span className="card-label">Ambiente</span>
                        <span>{item.environment || "—"}</span>
                      </div>
                      {item.license_expires_at && (
                        <div>
                          <span className="card-label">Licencia</span>
                          <span style={{ color: licencia.color, fontWeight: 600, fontSize: "0.82rem" }}>
                            {licencia.label}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="card-actions">
                      <Link className="button button-secondary" href={`/dashboard/integrations/${item.id}`}>
                        Abrir ficha
                      </Link>
                      <button className="button button-ghost" type="button" onClick={() => setViewItem(item)}>
                        Vista rápida
                      </button>
                      {canOperate && (
                        <button className="button button-ghost" type="button" disabled={ocupada !== null} onClick={() => handleTest(item)}>
                          Probar
                        </button>
                      )}
                      {canOperate && (
                        <button className="button button-secondary" type="button" disabled={ocupada !== null} onClick={() => handleCollect(item)}>
                          {ocupada === item.id ? "Procesando…" : "Recoger datos"}
                        </button>
                      )}
                      {isSuperAdmin && (
                        <button className="button button-danger button-sm" type="button" onClick={() => handleDelete(item)}>
                          Eliminar
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </article>

        {isAdmin && (
          <article className="panel">
            <IntegrationForm clients={clients} onCreated={load} />
          </article>
        )}
      </div>

      <Modal isOpen={!!viewItem} title="Detalle de consola" onClose={() => setViewItem(null)}>
        {viewItem ? (
          <div className="card-meta">
            <div><span className="card-label">Nombre</span><span>{viewItem.name}</span></div>
            <div><span className="card-label">Conector</span><ConMarca nombre={viewItem.connector_type} size={14} /></div>
            <div><span className="card-label">Cliente</span><span>{clientName(viewItem.client_id)}</span></div>
            <div><span className="card-label">Ambiente</span><span>{viewItem.environment || "—"}</span></div>
            <div><span className="card-label">Estado</span><span>{estadoConsola(viewItem).label}</span></div>
            <div><span className="card-label">Licencia</span><span>{viewItem.license_type || "—"}</span></div>
            {viewItem.license_expires_at && (
              <div>
                <span className="card-label">Vence</span>
                <span>{fechaCorta(viewItem.license_expires_at)}</span>
              </div>
            )}
            <div><span className="card-label">Dirección</span><ConMarca nombre={viewItem.base_url} url={viewItem.base_url} size={14} /></div>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
