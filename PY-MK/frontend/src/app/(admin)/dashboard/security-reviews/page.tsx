"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { CalendarCheck, CheckCircle, Clock, Plus, ShieldAlert, ShieldCheck } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createSecurityReview,
  DashboardClient,
  DashboardUser,
  deleteSecurityReview,
  exportSecurityReviewPdf,
  exportSecurityReviewsXlsx,
  getClients,
  getIntegrations,
  getSecurityReviews,
  getUsers,
  IntegrationItem,
  SecurityReviewItem,
} from "@/lib/api";
import { capsulaActiva } from "@/lib/capsulas";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { getReviewStatusLabel, getSeverityLabel } from "@/lib/labels";
import { Modal } from "@/components/ui/modal";
import { QK } from "@/lib/query-keys";
import { LoadingState } from "@/components/ui/query-state";

// Las consolas (integrations) y la puntuacion por host son de la capsula de
// telemetria. Apagada, sus rutas no existen en el backend: no se consultan ni se
// muestra lo que depende de ellas.
const TELEMETRIA = capsulaActiva("telemetria");
const SEVERITIES = ["critical", "high", "medium", "low", "info"];

const KPIS = [
  { valor: "scheduled", titulo: "Programadas", icono: Clock, color: "var(--warning)" },
  { valor: "in_progress", titulo: "En progreso", icono: ShieldAlert, color: "var(--primary)" },
  { valor: "closed", titulo: "Cerradas", icono: CheckCircle, color: "var(--success)" },
  { valor: "", titulo: "Total", icono: CalendarCheck, color: "var(--security)" },
];

export default function SecurityReviewsPage() {
  return (
    <Suspense fallback={<LoadingState>Cargando revisiones…</LoadingState>}>
      <SecurityReviewsContent />
    </Suspense>
  );
}

function SecurityReviewsContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedSeverity = searchParams.get("severity");
  const severity = SEVERITIES.find((value) => value === requestedSeverity) ?? "";
  const currentUser  = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin      = currentUser?.role === "admin" || isSuperAdmin;
  const queryClient  = useQueryClient();
  const [clientId, setClientId] = useState("");
  const [status, setStatus] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ client_id: "", integration_id: "", scheduled_at: "", reviewer_user_id: "" });
  const [saving, setSaving] = useState(false);

  const { data: clients = [] } = useQuery<DashboardClient[]>({
    queryKey: QK.clients(),
    queryFn: () => getClients(),
  });

  const { data: integrations = [] } = useQuery<IntegrationItem[]>({
    queryKey: QK.integrations(),
    queryFn: () => getIntegrations(),
    enabled: TELEMETRIA,
  });

  const { data: users = [] } = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
    enabled: isAdmin,
  });

  // El estado se filtra aqui y no en el servidor: si no, al elegir uno las demas cifras caen a 0.
  const reviewFilters = { client_id: clientId ? Number(clientId) : undefined };
  const { data: todas = [], isLoading: loading, error } = useQuery<SecurityReviewItem[]>({
    queryKey: QK.reviews(reviewFilters),
    queryFn: () => getSecurityReviews(reviewFilters),
  });
  const byStatus = todas.filter((r) => !status || r.status === status);
  // La severidad la filtra el servidor en una sola consulta; aparte, para que las
  // cifras por estado de arriba sigan contando todas las revisiones.
  const severityFilters = { ...reviewFilters, severity };
  const conSeveridad = useQuery<SecurityReviewItem[]>({
    queryKey: QK.reviews(severityFilters),
    queryFn: () => getSecurityReviews(severityFilters),
    enabled: !!severity,
  });
  const idsConSeveridad = new Set((conSeveridad.data ?? []).map((r) => r.id));
  const reviews = severity ? byStatus.filter((r) => idsConSeveridad.has(r.id)) : byStatus;
  const detailError = severity ? conSeveridad.error : null;
  const sinDatos = loading || !!error;

  function changeSeverity(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set("severity", value);
    else params.delete("severity");
    const query = params.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}${window.location.hash}`, { scroll: false });
  }

  function load() {
    queryClient.invalidateQueries({ queryKey: QK.reviews(reviewFilters) });
  }

  function clientName(id: number) {
    return clients.find((c) => c.id === id)?.company_name || `Cliente #${id}`;
  }

  async function handleCreate() {
    if (!form.client_id || !form.integration_id) return;
    setSaving(true);
    try {
      await createSecurityReview({
        client_id: Number(form.client_id),
        integration_id: Number(form.integration_id),
        scheduled_at: form.scheduled_at || null,
        reviewer_user_id: form.reviewer_user_id ? Number(form.reviewer_user_id) : null,
      });
      notifySuccess("Revisión creada");
      setCreateOpen(false);
      setForm({ client_id: "", integration_id: "", scheduled_at: "", reviewer_user_id: "" });
      load();
    } catch (err) {
      notifyError("No se pudo crear", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(review: SecurityReviewItem) {
    const confirmed = await confirmDelete({
      title: `¿Eliminar Revisión #${review.id}?`,
      text: "Se eliminarán todos los hallazgos, checklist y adjuntos.",
    });
    if (!confirmed) return;
    try {
      await deleteSecurityReview(review.id);
      queryClient.setQueryData(QK.reviews(reviewFilters), (prev?: SecurityReviewItem[]) =>
        prev ? prev.filter((r) => r.id !== review.id) : []
      );
      notifySuccess("Revisión eliminada");
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div><h2>Agenda de revisiones</h2></div>
        <div className="panel-actions">
          <button
            className="button button-ghost"
            type="button"
            onClick={() =>
              exportSecurityReviewsXlsx({
                client_id: clientId ? Number(clientId) : undefined,
                review_status: status || undefined,
              }).catch((err) => notifyError("No se pudo exportar", err instanceof Error ? err.message : undefined))
            }
          >
            Exportar XLSX
          </button>
          {isAdmin && TELEMETRIA && (
            <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>
              <Plus size={14} /> Nueva revisión
            </button>
          )}
        </div>
      </div>

      {!TELEMETRIA && (
        <p className="state-panel" role="status">
          Aquí se consultan las revisiones de consolas ya hechas. Para una evaluación nueva, crea un{" "}
          <Link href="/dashboard/audits">encargo de auditoría</Link>.
        </p>
      )}

      {/* KPI strip */}
      <div className="metrics-grid">
        {KPIS.map(({ valor, titulo, icono: Icono, color }) => (
          <button
            key={titulo}
            type="button"
            aria-pressed={status === valor}
            className="metric-card panel cursor-pointer text-left aria-pressed:!border-[color:var(--primary)] text-[color:var(--text)] [font:inherit]"
            onClick={() => setStatus(valor)}
          >
            <span className="row-center">
              <Icono size={16} aria-hidden="true" style={{ color }} />
              <span className="eyebrow m-0">{titulo}</span>
            </span>
            <strong style={{ fontSize: "2rem" }}>
              {sinDatos ? "—" : valor ? todas.filter((r) => r.status === valor).length : todas.length}
            </strong>
          </button>
        ))}
      </div>

      {/* Filters */}
      <article className="panel filters-panel">
        <div className="filters-grid">
          <select aria-label="Filtrar por cliente" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">Todos los clientes</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
          <select aria-label="Filtrar por estado" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos los estados</option>
            <option value="scheduled">{getReviewStatusLabel("scheduled")}</option>
            <option value="in_progress">{getReviewStatusLabel("in_progress")}</option>
            <option value="closed">{getReviewStatusLabel("closed")}</option>
          </select>
          <select name="severity" aria-label="Filtrar por severidad" value={severity} onChange={(e) => changeSeverity(e.target.value)}>
            <option value="">Todas las severidades</option>
            {SEVERITIES.map((value) => <option key={value} value={value}>{getSeverityLabel(value)}</option>)}
          </select>
        </div>
      </article>

      {/* Reviews list */}
      <article className="panel">
        {error || detailError ? (
          <p className="form-error" role="alert">No se pudieron cargar las revisiones: {(error ?? detailError)?.message}</p>
        ) : loading || (!!severity && conSeveridad.isPending) ? (
          <LoadingState>Cargando revisiones…</LoadingState>
        ) : reviews.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title={status || clientId || severity ? "Ninguna revisión con estos filtros" : "Aún no hay revisiones"}
            description="Una revisión evalúa una consola del cliente con checklist, hallazgos y recomendaciones."
            action={isAdmin && TELEMETRIA ? { label: "Nueva revisión", onClick: () => setCreateOpen(true) } : undefined}
          />
        ) : (
          <div className="card-grid">
            {reviews.map((review) => (
              <article className="card" key={review.id}>
                <div className="card-header">
                  <div className="card-title">
                    <strong>Revisión #{review.id}</strong>
                    <span className="card-subtitle">{clientName(review.client_id)}</span>
                  </div>
                  <div className="card-badges">
                    <span className={`badge ${getStatusBadgeClass(review.status)}`}>{getReviewStatusLabel(review.status)}</span>
                  </div>
                </div>
                <div className="card-meta">
                  <div>
                    <span className="card-label">Programada</span>
                    <span>{review.scheduled_at?.slice(0, 10) || "—"}</span>
                  </div>
                  <div>
                    <span className="card-label">Revisor</span>
                    <span>{users.find((u) => u.id === review.reviewer_user_id)?.full_name
                      ?? (!review.reviewer_user_id ? "Sin asignar" : review.reviewer_user_id === currentUser?.id ? "Tú" : "Asignada")}</span>
                  </div>
                  {review.executed_at && (
                    <div>
                      <span className="card-label">Ejecutada</span>
                      <span>{review.executed_at.slice(0, 10)}</span>
                    </div>
                  )}
                </div>
                <div className="card-actions">
                  <Link className="button button-secondary" href={`/dashboard/security-reviews/${review.id}`}>Ver detalle</Link>
                  <button
                    className="button button-ghost"
                    type="button"
                    onClick={() =>
                      exportSecurityReviewPdf(review.id).catch((err) =>
                        notifyError("No se pudo exportar PDF", err instanceof Error ? err.message : undefined)
                      )
                    }
                  >
                    PDF
                  </button>
                  {isSuperAdmin && (
                    <button className="button button-danger button-sm" type="button" onClick={() => handleDelete(review)}>
                      Eliminar
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </article>

      <Modal isOpen={createOpen} title="Nueva revisión de seguridad" onClose={() => setCreateOpen(false)}>
        {!TELEMETRIA ? (
          <p className="muted-small">
            Cada revisión se hace sobre una consola del cliente, y las consolas forman parte de la
            cápsula de telemetría, que está apagada en esta instancia. Por ahora no se pueden crear
            revisiones nuevas; las existentes se siguen consultando en esta página.
          </p>
        ) : (
        <div className="entity-form">
          <select aria-label="Cliente" value={form.client_id} onChange={(e) => setForm((f) => ({ ...f, client_id: e.target.value, integration_id: "" }))}>
            <option value="">Selecciona cliente *</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
          <select aria-label="Consola" value={form.integration_id} onChange={(e) => setForm((f) => ({ ...f, integration_id: e.target.value }))}>
            <option value="">Selecciona consola *</option>
            {integrations.filter((i) => !form.client_id || i.client_id === Number(form.client_id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label className="muted-small" htmlFor="revision-fecha">Fecha programada</label>
            <input id="revision-fecha" type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm((f) => ({ ...f, scheduled_at: e.target.value }))} />
          </div>
          <select aria-label="Revisor" value={form.reviewer_user_id} onChange={(e) => setForm((f) => ({ ...f, reviewer_user_id: e.target.value }))}>
            <option value="">Asignar revisor</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </select>
          <button className="button button-primary" type="button" onClick={handleCreate} disabled={saving || !form.client_id || !form.integration_id}>
            {saving ? "Creando..." : "Crear revisión"}
          </button>
        </div>
        )}
      </Modal>
    </section>
  );
}
