"use client";

import { ConMarca } from "@/components/ui/marca-icono";

import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { Activity, AlertTriangle, Clock, Server } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { AccesoConsola } from "@/components/consolas/acceso-consola";
import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import { rutaDisponible } from "@/lib/capsulas";

import {
  DeviceItem,
  getDevices,
  getIntegration,
  getSecurityReviews,
  getUsers,
  IntegrationItem,
  SecurityReviewItem,
  updateIntegration,
  DashboardUser,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { diasHasta, estadoConsola, fechaCorta, textoHace, textoLicencia } from "@/lib/consolas";
import { getDeviceStatusLabel, getReviewStatusLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { LoadingState } from "@/components/ui/query-state";

const environments = [{ value: "prod", label: "Producción" }, { value: "dev", label: "Desarrollo" }, { value: "lab", label: "Laboratorio" }];
const COLUMNAS = "!grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]";

export default function IntegrationDetailPage() {
  // Se me escapo en la primera pasada: la ruta de detalle era
  // alcanzable con la capsula apagada. rutaDisponible compara por
  // prefijo, pero solo sirve si la pagina la llama.
  if (!rutaDisponible("/dashboard/integrations")) notFound();
  const params = useParams();
  const integrationId = Number(params?.id);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();
  // El servidor solo deja editar la consola y listar el equipo a administración.
  const sesion = getStoredUser();
  const isAdmin = sesion ? isAdminRole(sesion.role) : false;

  const { data: integration, isLoading: intLoading, error: intError } = useQuery<IntegrationItem>({
    queryKey: QK.integration(integrationId),
    queryFn: () => getIntegration(integrationId),
    enabled: !!integrationId,
  });

  const { data: devices = [], isLoading: devicesLoading, isError: devicesError } = useQuery<DeviceItem[]>({
    queryKey: QK.devices({ integration_id: integrationId }),
    queryFn: () => getDevices({ integration_id: integrationId }),
    enabled: !!integrationId,
  });

  const { data: reviews = [], isLoading: reviewsLoading, isError: reviewsError } = useQuery<SecurityReviewItem[]>({
    queryKey: QK.reviews({ integration_id: integrationId }),
    queryFn: () => getSecurityReviews({ integration_id: integrationId }),
    enabled: !!integrationId,
  });

  const { data: users = [], isError: usersError } = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
    enabled: !!integrationId && isAdmin,
  });

  const [localIntegration, setLocalIntegration] = useState<IntegrationItem | null>(null);
  const currentIntegration = localIntegration ?? integration ?? null;

  const loading = intLoading;
  const error = intError ? (intError instanceof Error ? intError.message : "No se pudo cargar la consola") : "";

  async function save() {
    if (!currentIntegration) return;
    setSaving(true);
    try {
      const updated = await updateIntegration(currentIntegration.id, {
        name: currentIntegration.name,
        base_url: currentIntegration.base_url,
        status: currentIntegration.status,
        environment: currentIntegration.environment || null,
        license_type: currentIntegration.license_type || null,
        // Una fecha vacía no es una fecha válida para el servidor.
        license_expires_at: currentIntegration.license_expires_at || null,
        responsible_user_id: currentIntegration.responsible_user_id,
      });
      queryClient.setQueryData(QK.integration(integrationId), updated);
      setLocalIntegration(null);
      void queryClient.invalidateQueries({ queryKey: ["integrations"] });
      notifySuccess("Consola actualizada");
    } catch (err) {
      notifyError("No se pudo guardar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  function userName(userId?: number | null) {
    if (!userId) return "Sin asignar";
    return users.find((item) => item.id === userId)?.full_name || `Usuario ${userId}`;
  }

  if (loading) return <div className="state-panel" role="status">Cargando consola…</div>;
  if (error || !currentIntegration) return <div className="state-panel state-error" role="alert">{error || "Consola no encontrada"}</div>;

  // El borrador del formulario no cambia el estado mostrado hasta guardar.
  const guardada = integration ?? currentIntegration;
  const estado = estadoConsola(guardada);
  const licencia = textoLicencia(guardada.license_expires_at);
  const activeDevices = devices.filter((d) => d.status === "active").length;
  const pendingDevices = devices.filter((d) => d.status === "pending_review").length;
  const retiredDevices = devices.filter((d) => d.status === "retired").length;
  const isExpired = guardada.is_license_expired ?? false;
  const lastReview = reviews.length > 0
    ? reviews.reduce((a, b) => (a.executed_at ?? "") > (b.executed_at ?? "") ? a : b)
    : null;
  const daysSinceReview = lastReview?.executed_at
    ? -diasHasta(lastReview.executed_at)
    : null;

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

      {!reviewsLoading && !reviewsError && daysSinceReview === null ? (
        <div className="state-panel flex flex-wrap items-center justify-between gap-3">
          <span>{reviews.length === 0 ? "Esta consola todavía no tiene revisiones de seguridad." : "Esta consola tiene revisiones, pero ninguna ejecutada."}</span>
          <Link href="/dashboard/security-reviews" className="button button-secondary button-sm">Ir a revisiones</Link>
        </div>
      ) : daysSinceReview !== null && daysSinceReview > 90 ? (
        <div className="state-panel flex flex-wrap items-center justify-between gap-3" style={{ borderColor: "var(--warning)" }}>
          <span>Última revisión {textoHace(daysSinceReview)}. Conviene programar otra.</span>
          <Link href="/dashboard/security-reviews" className="button button-secondary button-sm">Ir a revisiones</Link>
        </div>
      ) : null}

      {/* KPI strip */}
      <div className="metrics-grid">
        <article className="metric-card panel">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Server size={16} style={{ color: "var(--primary)", opacity: 0.7 }} />
            <span className="eyebrow" style={{ margin: 0 }}>Equipos activos</span>
          </div>
          <strong style={{ fontSize: "2rem", color: activeDevices > 0 ? "var(--success)" : "var(--muted)" }}>{devicesError ? "—" : activeDevices}</strong>
          <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>{devicesError ? "No se pudo cargar" : `${devices.length} en total`}</span>
        </article>

        <article className="metric-card panel">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={16} style={{ color: "var(--warning)", opacity: 0.7 }} />
            <span className="eyebrow" style={{ margin: 0 }}>Pendientes de revisión</span>
          </div>
          <strong style={{ fontSize: "2rem", color: pendingDevices > 0 ? "var(--warning)" : "var(--success)" }}>{devicesError ? "—" : pendingDevices}</strong>
          <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>{devicesError ? "No se pudo cargar" : `${retiredDevices} retirados`}</span>
        </article>

        <article className="metric-card panel">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Clock size={16} style={{ color: isExpired ? "var(--danger)" : "var(--primary)", opacity: 0.7 }} />
            <span className="eyebrow" style={{ margin: 0 }}>Licencia</span>
          </div>
          <strong style={{ fontSize: "1.3rem", color: "var(--text)" }}>
            {guardada.license_type || "—"}
          </strong>
          <span style={{ color: licencia.color, fontSize: "0.8rem", fontWeight: isExpired ? 600 : 400 }}>
            {licencia.label}
          </span>
        </article>

        <article className="metric-card panel">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Activity size={16} style={{ color: "var(--security)", opacity: 0.7 }} />
            <span className="eyebrow" style={{ margin: 0 }}>Revisiones</span>
          </div>
          <strong style={{ fontSize: "2rem", color: daysSinceReview !== null ? "var(--success)" : "var(--muted)" }}>{reviewsError ? "—" : reviews.length}</strong>
          <span style={{ color: daysSinceReview !== null && daysSinceReview > 90 ? "var(--warning)" : "var(--muted)", fontSize: "0.8rem" }}>
            {reviewsError ? "No se pudo cargar" : daysSinceReview !== null ? `Última ${textoHace(daysSinceReview)}` : "Ninguna ejecutada"}
          </span>
        </article>
      </div>

      {/* Edit form */}
      {isAdmin ? (
      <article className="panel">
        <div className="panel-head">
          <div><p className="eyebrow">Configuración</p><h3>Editar consola</h3></div>
        </div>
        <div className="entity-form">
          <input aria-label="Nombre" maxLength={120} value={currentIntegration.name} onChange={(e) => setLocalIntegration({ ...currentIntegration, name: e.target.value })} placeholder="Nombre" />
          <input aria-label="Dirección" maxLength={255} value={currentIntegration.base_url} onChange={(e) => setLocalIntegration({ ...currentIntegration, base_url: e.target.value })} placeholder="Dirección (https://…)" />
          <select aria-label="Entorno" value={currentIntegration.environment || ""} onChange={(e) => setLocalIntegration({ ...currentIntegration, environment: e.target.value })}>
            <option value="">Sin entorno</option>
            {environments.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <input aria-label="Tipo de licencia" maxLength={100} value={currentIntegration.license_type || ""} onChange={(e) => setLocalIntegration({ ...currentIntegration, license_type: e.target.value })} placeholder="Tipo de licencia" />
          <label className="form-field">
            <span className="form-label">Vencimiento de licencia</span>
            <input type="date" value={currentIntegration.license_expires_at || ""} onChange={(e) => setLocalIntegration({ ...currentIntegration, license_expires_at: e.target.value })} />
          </label>
          <select aria-label="Responsable" disabled={usersError} value={currentIntegration.responsible_user_id || ""} onChange={(e) => setLocalIntegration({ ...currentIntegration, responsible_user_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{usersError ? "No se pudo cargar el equipo" : "Sin responsable"}</option>
            {users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
          </select>
          <button className="button button-primary" type="button" onClick={save} disabled={saving}>{saving ? "Guardando…" : "Guardar cambios"}</button>
        </div>
      </article>
      ) : null}

      {isAdmin ? (
        <AccesoConsola consola={guardada} onChange={(consola) => queryClient.setQueryData(QK.integration(integrationId), consola)} />
      ) : null}

      {/* Devices table */}
      <article className="panel">
        <div className="panel-head">
          <div><p className="eyebrow">Inventario</p><h3>Equipos asociados</h3></div>
          <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>{devicesError ? "" : `${devices.length} ${devices.length === 1 ? "equipo" : "equipos"}`}</span>
        </div>
        {devicesLoading ? (
          <LoadingState>Cargando equipos…</LoadingState>
        ) : devicesError ? (
          <p className="state-error" role="alert">No se pudieron cargar los equipos.</p>
        ) : devices.length === 0 ? (
          <div className="empty-state">Esta consola no tiene equipos.</div>
        ) : (
          <div className="table-like">
            <div className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}><span>Equipo</span><span>Tipo</span><span>IP</span><span>Etiqueta</span><span>Estado</span></div>
            {devices.map((device) => (
              <div className={`table-row ${COLUMNAS} max-[900px]:!grid-cols-1`} key={device.id}>
                <span>{device.hostname}</span>
                <span>{device.device_type || "—"}</span>
                <span>{device.ip_address || "—"}</span>
                <span>{device.asset_tag || "—"}</span>
                <span><span className={`badge ${getStatusBadgeClass(device.status)}`}>{getDeviceStatusLabel(device.status)}</span></span>
              </div>
            ))}
          </div>
        )}
      </article>

      {/* Reviews table */}
      <article className="panel">
        <div className="panel-head">
          <div><p className="eyebrow">Seguridad</p><h3>Revisiones</h3></div>
          <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>{reviewsError ? "" : `${reviews.length} ${reviews.length === 1 ? "revisión" : "revisiones"}`}</span>
        </div>
        {reviewsLoading ? (
          <LoadingState>Cargando revisiones…</LoadingState>
        ) : reviewsError ? (
          <p className="state-error" role="alert">No se pudieron cargar las revisiones.</p>
        ) : reviews.length === 0 ? (
          <div className="empty-state">No hay revisiones asociadas.</div>
        ) : (
          <div className="table-like">
            <div className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}><span>Revisión</span><span>Estado</span><span>Revisor</span><span>Programada</span><span>Acción</span></div>
            {reviews.map((review) => (
              <div className={`table-row items-center ${COLUMNAS} max-[900px]:!grid-cols-1`} key={review.id}>
                <span>#{review.id}</span>
                <span><span className={`badge ${getStatusBadgeClass(review.status)}`}>{getReviewStatusLabel(review.status)}</span></span>
                <span>{userName(review.reviewer_user_id)}</span>
                <span>{fechaCorta(review.scheduled_at)}</span>
                <span><Link className="button button-ghost button-sm" aria-label={`Ver revisión ${review.id}`} href={`/dashboard/security-reviews/${review.id}`}>Ver</Link></span>
              </div>
            ))}
          </div>
        )}
      </article>
    </section>
  );
}
