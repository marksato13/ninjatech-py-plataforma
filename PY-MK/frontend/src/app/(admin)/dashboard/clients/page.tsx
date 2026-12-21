"use client";

import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { DashboardClient, deleteClient, exportClientsXlsx, getClients, updateClient } from "@/lib/api";
import { Building2, FileDown, MapPin, Server, Ticket as TicketIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

import { useCommercialAccess } from "@/components/commercial/access";
import { ClientForm } from "@/components/forms/client-form";
import { Modal } from "@/components/ui/modal";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import {
  formatClientStatus,
  getStatusBadgeClass,
} from "@/lib/role-utils";
import { QK } from "@/lib/query-keys";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { isActiveClient } from "@/lib/dashboard-filters";
import { useClientScope, useDashboardList } from "@/lib/hooks/use-dashboard-list";
import { NOMBRE_MODO } from "@/lib/modo";

const STATUS_OPTIONS = ["prospect", "active", "paused"];
const SECTOR_OPTIONS = ["Finanzas", "Salud", "Educación", "Retail", "Manufactura", "Gobierno", "Tecnología", "Otro"];

export default function ClientsPage() {
  return <Suspense fallback={<Skeleton label="Cargando clientes" />}><ClientsRoute /></Suspense>;
}

function ClientsRoute() {
  const list = useDashboardList(STATUS_OPTIONS, "");
  if (list.accessPending) return <Skeleton label="Cargando clientes" />;
  if (!list.canReadClients) return <p role="alert">No se puede consultar el listado de clientes con tu acceso actual.</p>;
  return <ClientList list={list} />;
}

function ClientList({ list }: { list: ReturnType<typeof useDashboardList> }) {
  const { status: estado, mode } = list;
  const { viewer: currentUser, canRead, canWrite } = useCommercialAccess();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin = canWrite("clients");
  const queryClient  = useQueryClient();
  const [createOpen, setCreateOpen]   = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [editClient, setEditClient]   = useState<DashboardClient | null>(null);
  const [editForm, setEditForm]       = useState<Partial<DashboardClient>>({});
  const [editSaving, setEditSaving]   = useState(false);

  const { data: clients = [], isLoading, error: queryError } = useQuery({
    queryKey: QK.clients(),
    queryFn: () => getClients(),
  });

  const scope = useClientScope(clients, mode, list.canReadProjects && canRead("projects"));
  const [exporting, setExporting] = useState(false);

  function openEdit(client: DashboardClient) {
    setEditClient(client);
    setEditForm({
      company_name:      client.company_name,
      legal_name:        client.legal_name ?? "",
      tax_id:            client.tax_id ?? "",
      commercial_status: client.commercial_status,
      sector:            client.sector ?? "",
      size:              client.size ?? "",
      city:              client.city ?? "",
      country:           client.country ?? "",
      notes:             client.notes ?? "",
    });
  }

  async function handleExport() {
    setExporting(true);
    try {
      await exportClientsXlsx();
      notifySuccess("Listado exportado");
    } catch (err) {
      notifyError("No se pudo exportar", err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteClient(clientId: number) {
    const confirmed = await confirmDelete({
      title: "¿Eliminar este cliente?",
      text: "Solo se puede eliminar un cliente sin sedes, contactos, servicios ni otros registros asociados. Si los tiene, cámbialo a pausado.",
    });
    if (!confirmed) return;
    try {
      await deleteClient(clientId);
      queryClient.setQueryData(QK.clients(), (prev?: DashboardClient[]) =>
        prev ? prev.filter((c) => c.id !== clientId) : []
      );
      setEditClient(null);
      notifySuccess("Cliente eliminado");
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  async function handleSaveEdit() {
    if (!editClient) return;
    if (editForm.tax_id && editForm.tax_id.length !== 11) {
      notifyError("El RUC tiene 11 dígitos", "Corrígelo o déjalo vacío.");
      return;
    }
    setEditSaving(true);
    try {
      const updated = await updateClient(editClient.id, editForm);
      queryClient.setQueryData(QK.clients(), (prev?: DashboardClient[]) =>
        prev ? prev.map((c) => (c.id === updated.id ? { ...c, ...updated, service_families: c.service_families } : c)) : [updated]
      );
      notifySuccess("Cliente actualizado");
      setEditClient(null);
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setEditSaving(false);
    }
  }

  const texto = busqueda.trim().toLowerCase();
  const inMode = clients.filter((c) => scope.matches(c.id));
  const visibles = inMode.filter((c) =>
    (estado === "active" ? isActiveClient(c) : !estado || c.commercial_status === estado) &&
    (!texto || [c.company_name, c.sector, c.city].some((v) => v?.toLowerCase().includes(texto))),
  );

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Módulo</p>
          <h2>Clientes</h2>
          {list.localLine ? (
            <button className="button button-ghost button-sm" type="button" onClick={list.clearLine}>
              Quitar filtro de {NOMBRE_MODO[mode]}
            </button>
          ) : !scope.pending && !scope.error && <AvisoModo modo={mode} visibles={inMode.length} total={clients.length} />}
        </div>
        <div className="panel-actions">
          {isAdmin && (
            <button className="button button-ghost button-sm" type="button" onClick={handleExport} disabled={exporting}>
              <FileDown size={14} />
              {exporting ? "Exportando…" : "Exportar todos los clientes (XLSX)"}
            </button>
          )}
          {isAdmin && (
            <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>
              Nuevo cliente
            </button>
          )}
        </div>
      </div>

      {mode !== "todo" && !list.canReadProjects && (
        <p className="muted-small" role="status">El filtro de línea solo considera servicios. Los proyectos no están disponibles.</p>
      )}
      {queryError || scope.error ? (
        <p className="form-error" role="alert">
          {queryError ? "No se pudieron cargar los clientes." : "No se pudo consultar la línea de los proyectos."}
        </p>
      ) : isLoading || scope.pending ? (
        <Skeleton label="Cargando clientes" />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="Aún no hay clientes"
          description="Cada cliente reúne sus equipos, revisiones y tickets. Registra el primero para empezar."
          action={isAdmin ? { label: "Nuevo cliente", onClick: () => setCreateOpen(true) } : undefined}
        />
      ) : (
        <>
        <article className="panel filters-panel">
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
            <input className="input" type="search" aria-label="Buscar cliente" placeholder="Empresa, sector o ciudad" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            <select className="input" aria-label="Estado del cliente" value={estado} onChange={(e) => list.setStatus(e.target.value)}>
              <option value="">Todos los estados</option>
              {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{formatClientStatus(s)}</option>)}
            </select>
          </div>
        </article>
        <p className="muted-small" role="status">
          {visibles.length ? `${visibles.length} de ${inMode.length} clientes` : "Ningún cliente coincide con los filtros."}
          {(texto || estado) && (
            <button className="button button-ghost button-sm" type="button"
              onClick={() => { setBusqueda(""); list.setStatus(""); }}>Limpiar búsqueda y estado</button>
          )}
        </p>
        <div className="card-grid">
          {visibles.map((client) => (
            <article className="card person-card" key={client.id}>
              <div className="card-header">
                <Avatar name={client.company_name} size="lg" />
                <div className="card-title">
                  <strong>{client.company_name}</strong>
                  <span className="card-subtitle">{client.sector || "Sin sector"}</span>
                </div>
                <div className="card-badges">
                  <span className={`badge ${getStatusBadgeClass(client.commercial_status)}`}>
                    {formatClientStatus(client.commercial_status)}
                  </span>
                  {canRead("devices") && canRead("integrations") && (client.devices_count ?? 0) > 0 && (
                    <span className="badge" title={`${client.devices_count} dispositivos monitoreados`}>
                      <Server size={16} aria-hidden="true" />{client.devices_count}
                    </span>
                  )}
                  {canRead("tickets") && (client.open_tickets_count ?? 0) > 0 && (
                    <span className="badge" title={`${client.open_tickets_count} tickets abiertos`}>
                      <TicketIcon size={16} aria-hidden="true" />{client.open_tickets_count}
                    </span>
                  )}
                </div>
              </div>
              <div className="card-meta">
                <div>
                  <span className="card-label">Tamaño</span>
                  <span>{client.size || "—"}</span>
                </div>
                <div>
                  <span className="card-label">Ubicación</span>
                  <span className="inline-meta">
                    {(client.city || client.country) ? (
                      <>
                        <MapPin size={16} aria-hidden="true" />
                        {[client.city, client.country].filter(Boolean).join(", ")}
                      </>
                    ) : "—"}
                  </span>
                </div>
              </div>
              <div className="card-actions">
                <Link className="button button-primary" href={`/dashboard/clients/${client.id}`}>
                  Ver perfil
                </Link>
                {isAdmin && (
                  <button className="button button-secondary" type="button" onClick={() => openEdit(client)}>
                    Editar
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
        </>
      )}

      {/* Modal: crear cliente */}
      <Modal isOpen={isAdmin && createOpen} title="Nuevo cliente" onClose={() => setCreateOpen(false)}>
        <ClientForm
          onCreated={(client) => {
            queryClient.setQueryData(QK.clients(), (prev?: DashboardClient[]) =>
              prev ? [...prev, client] : [client]
            );
            setCreateOpen(false);
          }}
        />
      </Modal>

      {/* Modal: editar cliente */}
      <Modal isOpen={isAdmin && !!editClient} title="Editar cliente" onClose={() => setEditClient(null)}>
        {editClient ? (
          <div className="entity-form">
            <label className="form-field">Nombre de empresa
              <input
                aria-label="Nombre de empresa" placeholder="Nombre de empresa" maxLength={160}
                value={editForm.company_name ?? ""}
                onChange={(e) => setEditForm((f) => ({ ...f, company_name: e.target.value }))}
              />
            </label>
            <label className="form-field">Razón social
              <input
                aria-label="Razón social" placeholder="Razón social" maxLength={200}
                value={editForm.legal_name ?? ""}
                onChange={(e) => setEditForm((f) => ({ ...f, legal_name: e.target.value }))}
              />
            </label>
            <label className="form-field">RUC
              <input
                aria-label="RUC" placeholder="RUC, 11 dígitos" inputMode="numeric"
                value={editForm.tax_id ?? ""}
                onChange={(e) => setEditForm((f) => ({ ...f, tax_id: e.target.value.replace(/\D/g, "").slice(0, 11) }))}
              />
            </label>
            <label className="form-field">Estado comercial
              <select aria-label="Estado comercial"
                value={editForm.commercial_status ?? ""}
                onChange={(e) => setEditForm((f) => ({ ...f, commercial_status: e.target.value }))}
              >
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{formatClientStatus(s)}</option>)}
              </select>
            </label>
            <label className="form-field">Sector
              <select aria-label="Sector"
                value={editForm.sector ?? ""}
                onChange={(e) => setEditForm((f) => ({ ...f, sector: e.target.value }))}
              >
                <option value="">Sector</option>
                {SECTOR_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="form-field">Tamaño
              <input
                placeholder="Tamaño (startup / pyme / enterprise)"
                value={editForm.size ?? ""}
                onChange={(e) => setEditForm((f) => ({ ...f, size: e.target.value }))}
              />
            </label>
            <div className="form-grid form-grid--2">
              <label className="form-field">Ciudad
                <input
                  placeholder="Ciudad"
                  value={editForm.city ?? ""}
                  onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                />
              </label>
              <label className="form-field">País
                <input
                  placeholder="País"
                  value={editForm.country ?? ""}
                  onChange={(e) => setEditForm((f) => ({ ...f, country: e.target.value }))}
                />
              </label>
            </div>
            <label className="form-field">Notas internas
              <textarea
                placeholder="Notas internas"
                rows={3}
                value={editForm.notes ?? ""}
                onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </label>
            <div className="panel-actions">
              <button
                className="button button-primary"
                type="button"
                disabled={editSaving}
                onClick={handleSaveEdit}
              >
                {editSaving ? "Guardando…" : "Guardar cambios"}
              </button>
              <button className="button button-ghost" type="button" onClick={() => setEditClient(null)}>
                Cancelar
              </button>
              {isSuperAdmin && (
                <button
                  className="button button-destructive"
                  type="button"
                  onClick={() => handleDeleteClient(editClient.id)}
                >
                  Eliminar cliente
                </button>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
