"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { LinkedTasks } from "@/components/tasks/linked-tasks";
import { positiveId } from "@/lib/task-evidence";
import { AlertTriangle, CheckCircle, Plus, XCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

import {
  createChecklistItem,
  createReviewAttachment,
  createReviewFinding,
  createReviewRecommendation,
  createTicketFromFinding,
  DashboardUser,
  deleteSecurityReview,
  exportSecurityReviewPdf,
  getSecurityReview,
  getSupportTickets,
  getUsers,
  patchReviewFinding,
  ReviewFindingItem,
  SecurityReviewDetail,
  SupportTicketItem,
  updateSecurityReview,
} from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { getFindingStatusLabel, getRecommendationStatusLabel, getReviewStatusLabel, getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";

type TabKey = "info" | "checklist" | "findings" | "recommendations" | "attachments" | "tickets";

const SEVERITY_BADGE: Record<string, string> = {
  critical: "badge-rejected",
  high:     "badge-pending",
  medium:   "badge-draft",
  low:      "badge-active",
  info:     "badge-info",
};

// ChecklistResult y FindingStatus (app/db/models/enums.py)
const RESULT_LABEL: Record<string, string> = { ok: "Cumple", fail: "No cumple", na: "No aplica" };
const FINDING_STATUS = ["open", "in_progress", "resolved", "accepted"];

const TAB_LABEL: Record<TabKey, string> = {
  info: "Información",
  checklist: "Checklist",
  findings: "Hallazgos",
  recommendations: "Recomendaciones",
  attachments: "Evidencias",
  tickets: "Tickets",
};

export default function SecurityReviewDetailPage() {
  return <Suspense fallback={<p role="status">Cargando revisión…</p>}><ReviewRoute /></Suspense>;
}

function ReviewRoute() {
  const finding = positiveId(useSearchParams().get("hallazgo"));
  return <ReviewDetail key={finding} requested={finding} />;
}

function ReviewDetail({ requested }: { requested: number | null }) {
  const selectedFinding = useRef<HTMLDivElement>(null);
  const params = useParams();
  const router = useRouter();
  const reviewId = Number(params?.id);
  const currentUser  = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin = isSuperAdmin || currentUser?.role === "admin";
  const [reviewOverride, setReviewOverride] = useState<SecurityReviewDetail | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>(requested ? "findings" : "info");
  const [savingInfo, setSavingInfo] = useState(false);
  // New finding form
  const [newFinding, setNewFinding] = useState({ severity: "medium", title: "", description: "", evidence_url: "" });
  const [addingFinding, setAddingFinding] = useState(false);
  // New attachment form
  const [newAttach, setNewAttach] = useState({ file_url: "", filename: "" });
  const [addingAttach, setAddingAttach] = useState(false);
  // New recommendation form
  const [newRec, setNewRec] = useState({ recommendation: "", owner_user_id: "", due_date: "" });
  const [addingRec, setAddingRec] = useState(false);

  const { data: reviewData, isLoading: reviewLoading, error: reviewError } = useQuery<SecurityReviewDetail>({
    queryKey: QK.review(reviewId),
    queryFn: () => getSecurityReview(reviewId),
    enabled: !!reviewId,
  });

  const { data: users = [] } = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
    enabled: !!reviewId && isAdmin,
  });

  const { data: allTickets = [], isError: ticketsError } = useQuery<SupportTicketItem[]>({
    queryKey: QK.tickets({}),
    queryFn: () => getSupportTickets({}),
    enabled: !!reviewId,
  });

  const [newCheck, setNewCheck] = useState({ criteria: "", result: "", notes: "" });
  const [addingCheck, setAddingCheck] = useState(false);
  const [closing, setClosing] = useState(false);

  // Sin cambios previos la copia local es null: se parte de lo que devolvió el servidor.
  function editReview(cambio: (r: SecurityReviewDetail) => SecurityReviewDetail) {
    setReviewOverride((previo) => {
      const base = previo ?? reviewData;
      return base ? cambio(base) : previo;
    });
  }

  const loading = reviewLoading;
  const activeReview = reviewOverride ?? reviewData ?? null;
  const [localTickets, setLocalTickets] = useState<SupportTicketItem[]>([]);
  const tickets = [...allTickets.filter((t) => t.review_id === activeReview?.id), ...localTickets];

  function userName(userId?: number | null) {
    if (!userId) return "-";
    // La lista de cuentas solo la lee administración.
    return users.find((u) => u.id === userId)?.full_name ?? (userId === currentUser?.id ? "Tú" : "Asignada");
  }

  async function saveInfo() {
    if (!review) return;
    setSavingInfo(true);
    try {
      const updated = await updateSecurityReview(review.id, {
        status: review.status,
        reviewer_user_id: review.reviewer_user_id,
        scheduled_at: review.scheduled_at,
        executed_at: review.executed_at,
        notes: review.notes,
      });
      setReviewOverride({ ...review, ...updated });
      notifySuccess("Revisión actualizada");
    } catch (err) {
      notifyError("No se pudo guardar", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingInfo(false);
    }
  }

  async function addChecklist() {
    if (!newCheck.criteria.trim()) return;
    setAddingCheck(true);
    try {
      const item = await createChecklistItem(reviewId, {
        criteria: newCheck.criteria.trim(),
        result: newCheck.result || null,
        notes: newCheck.notes.trim() || null,
      });
      editReview((r) => ({ ...r, checklist_items: [...r.checklist_items, item] }));
      setNewCheck({ criteria: "", result: "", notes: "" });
      notifySuccess("Criterio agregado");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAddingCheck(false);
    }
  }

  async function closeReview() {
    setClosing(true);
    try {
      const updated = await updateSecurityReview(reviewId, { status: "closed", reviewer_user_id: review.reviewer_user_id });
      editReview((r) => ({ ...r, ...updated }));
      notifySuccess("Revisión cerrada");
    } catch (err) {
      notifyError("No se pudo cerrar", err instanceof Error ? err.message : undefined);
    } finally {
      setClosing(false);
    }
  }

  async function addFinding() {
    if (!newFinding.title) return;
    setAddingFinding(true);
    try {
      const created = await createReviewFinding(reviewId, {
        severity: newFinding.severity,
        title: newFinding.title,
        description: newFinding.description || null,
        evidence_url: newFinding.evidence_url || null,
      });
      editReview((r) => ({ ...r, findings: [...r.findings, created] }));
      setNewFinding({ severity: "medium", title: "", description: "", evidence_url: "" });
      notifySuccess("Hallazgo agregado");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAddingFinding(false);
    }
  }

  async function patchFinding(finding: ReviewFindingItem, estadoPrevio: string) {
    try {
      const updated = await patchReviewFinding(finding.id, { status: finding.status });
      editReview((r) => ({ ...r, findings: r.findings.map((f) => f.id === finding.id ? { ...f, ...updated } : f) }));
    } catch (err) {
      editReview((r) => ({ ...r, findings: r.findings.map((f) => f.id === finding.id ? { ...f, status: estadoPrevio } : f) }));
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    }
  }

  async function addRecommendation() {
    if (!newRec.recommendation) return;
    setAddingRec(true);
    try {
      const created = await createReviewRecommendation(reviewId, {
        recommendation: newRec.recommendation,
        owner_user_id: newRec.owner_user_id ? Number(newRec.owner_user_id) : null,
        due_date: newRec.due_date || null,
      });
      editReview((r) => ({ ...r, recommendations: [...r.recommendations, created] }));
      setNewRec({ recommendation: "", owner_user_id: "", due_date: "" });
      notifySuccess("Recomendación agregada");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAddingRec(false);
    }
  }

  async function addAttachment() {
    if (!newAttach.file_url || !newAttach.filename) return;
    setAddingAttach(true);
    try {
      const created = await createReviewAttachment(reviewId, { file_url: newAttach.file_url, filename: newAttach.filename });
      editReview((r) => ({ ...r, attachments: [...r.attachments, created] }));
      setNewAttach({ file_url: "", filename: "" });
      notifySuccess("Evidencia agregada");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAddingAttach(false);
    }
  }

  async function createTicket(finding: ReviewFindingItem) {
    try {
      const ticket = await createTicketFromFinding(finding.id, { priority: finding.severity === "critical" ? "critical" : "high", category: "security" });
      setLocalTickets((current) => [...current, ticket]);
      notifySuccess("Ticket creado", `#${ticket.id} — ${ticket.title}`);
    } catch (err) {
      notifyError("No se pudo crear ticket", err instanceof Error ? err.message : undefined);
    }
  }

  const destination = activeReview?.findings.find(item => item.id === requested);
  useEffect(() => {
    if (activeTab !== "findings" || !selectedFinding.current) return;
    selectedFinding.current.focus({ preventScroll: true });
    selectedFinding.current.scrollIntoView({ block: "center" });
  }, [activeTab, destination?.id]);

  if (loading) return <div className="state-panel">Cargando revisión...</div>;
  if (!activeReview) return <div className="state-panel state-error" role="alert">{reviewError ? `No se pudo cargar la revisión: ${reviewError.message}` : "Revisión no encontrada"}</div>;

  // Use local state override if available (for inline edits), otherwise use query data
  const review = activeReview;
  // La asignación guardada, no la que se está eligiendo en el formulario.
  const canEdit = isAdmin || (!!currentUser && reviewData?.reviewer_user_id === currentUser.id);

  const criticalCount = review.findings.filter((f) => f.severity === "critical" && (f.status === "open" || f.status === "in_progress")).length;
  const openFindings = review.findings.filter((f) => f.status === "open" || f.status === "in_progress").length;
  const checklistDone = review.checklist_items.filter((c) => c.result === "ok" || c.result === "na").length;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Revisión de seguridad</p>
          <h2>Revisión #{review.id}</h2>
        </div>
        <div className="panel-actions">
          <Link className="button button-ghost" href="/dashboard/security-reviews">Volver</Link>
          {canEdit && (
            <button
              className="button button-secondary"
              type="button"
              onClick={async () => {
                try { await exportSecurityReviewPdf(review.id); notifySuccess("PDF descargado"); }
                catch (err) { notifyError("No se pudo exportar PDF", err instanceof Error ? err.message : undefined); }
              }}
            >
              Exportar PDF
            </button>
          )}
          <span className={`badge ${getStatusBadgeClass(review.status)}`}>{getReviewStatusLabel(review.status)}</span>
          {canEdit && review.status !== "closed" && (
            <button className="button button-primary" type="button" onClick={closeReview} disabled={closing}>{closing ? "Cerrando..." : "Cerrar revisión"}</button>
          )}
          {isSuperAdmin && (
            <button className="button button-danger button-sm" type="button" onClick={async () => {
              const confirmed = await confirmDelete({ title: `¿Eliminar Revisión #${review.id}?`, text: "Se eliminarán todos los hallazgos, checklist y adjuntos." });
              if (!confirmed) return;
              try {
                await deleteSecurityReview(review.id);
                notifySuccess("Revisión eliminada");
                router.push("/dashboard/security-reviews");
              } catch (err) {
                notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
              }
            }}>Eliminar</button>
          )}
        </div>
      </div>

      {!canEdit && (
        <p className="state-panel" role="status">Solo lectura: puedes editar las revisiones que tienes asignadas.</p>
      )}

      {/* Mini KPIs */}
      {review.findings.length > 0 && (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 8, background: criticalCount > 0 ? "rgba(239,68,68,0.10)" : "var(--row)", border: "1px solid var(--line)", fontSize: "0.82rem" }}>
            <AlertTriangle size={14} style={{ color: criticalCount > 0 ? "var(--danger)" : "var(--muted)" }} />
            <span style={{ color: criticalCount > 0 ? "var(--danger)" : "var(--muted)", fontWeight: criticalCount > 0 ? 600 : 400 }}>{criticalCount === 1 ? "1 crítico abierto" : `${criticalCount} críticos abiertos`}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 8, background: "var(--row)", border: "1px solid var(--line)", fontSize: "0.82rem" }}>
            <XCircle size={14} style={{ color: "var(--warning)" }} />
            <span style={{ color: "var(--muted)" }}>{openFindings === 1 ? "1 hallazgo abierto" : `${openFindings} hallazgos abiertos`}</span>
          </div>
          {review.checklist_items.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 8, background: "var(--row)", border: "1px solid var(--line)", fontSize: "0.82rem" }}>
              <CheckCircle size={14} style={{ color: "var(--success)" }} />
              <span style={{ color: "var(--muted)" }}>{checklistDone}/{review.checklist_items.length} checklist</span>
            </div>
          )}
        </div>
      )}

      <div className="tab-list">
        {(["info","checklist","findings","recommendations","attachments","tickets"] as TabKey[]).map((tab) => (
          <button key={tab} className={`tab ${activeTab === tab ? "tab-active" : ""}`} onClick={() => setActiveTab(tab)} type="button" aria-pressed={activeTab === tab}>
            {TAB_LABEL[tab]}
            {tab === "findings" && review.findings.length > 0 && <span className="pill" style={{ marginLeft: 6 }}>{review.findings.length}</span>}
            {tab === "tickets" && tickets.length > 0 && <span className="pill" style={{ marginLeft: 6 }}>{tickets.length}</span>}
          </button>
        ))}
      </div>

      {/* INFO TAB */}
      {activeTab === "info" && (
        <article className="panel">
          <div className="panel-head"><div><p className="eyebrow">Detalles</p><h3>Información general</h3></div></div>
          <div className="entity-form">
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label htmlFor="rev-estado" style={{ color: "var(--muted)", fontSize: "0.78rem" }}>Estado</label>
              <select id="rev-estado" disabled={!canEdit} value={review.status} onChange={(e) => setReviewOverride({ ...review, status: e.target.value })}>
                {["scheduled", "in_progress", "closed"].map((s) => <option key={s} value={s}>{getReviewStatusLabel(s)}</option>)}
              </select>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label htmlFor="rev-revisor" style={{ color: "var(--muted)", fontSize: "0.78rem" }}>Revisor</label>
              <select id="rev-revisor" disabled={!canEdit} value={review.reviewer_user_id || ""} onChange={(e) => setReviewOverride({ ...review, reviewer_user_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Sin asignar</option>
                {review.reviewer_user_id && !users.some((u) => u.id === review.reviewer_user_id) ? (
                  <option value={review.reviewer_user_id}>{userName(review.reviewer_user_id)}</option>
                ) : null}
                {users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label htmlFor="rev-fecha-programada" style={{ color: "var(--muted)", fontSize: "0.78rem" }}>Fecha programada</label>
              <input id="rev-fecha-programada" disabled={!canEdit} type="datetime-local" value={review.scheduled_at?.slice(0, 16) || ""} onChange={(e) => setReviewOverride({ ...review, scheduled_at: e.target.value || null })} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label htmlFor="rev-fecha-ejecutada" style={{ color: "var(--muted)", fontSize: "0.78rem" }}>Fecha ejecutada</label>
              <input id="rev-fecha-ejecutada" disabled={!canEdit} type="datetime-local" value={review.executed_at?.slice(0, 16) || ""} onChange={(e) => setReviewOverride({ ...review, executed_at: e.target.value || null })} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label htmlFor="rev-notas" style={{ color: "var(--muted)", fontSize: "0.78rem" }}>Notas</label>
              <textarea id="rev-notas" disabled={!canEdit} value={review.notes || ""} onChange={(e) => setReviewOverride({ ...review, notes: e.target.value })} rows={3} placeholder="Observaciones generales de la revisión..." />
            </div>
            {canEdit && (
              <button className="button button-primary" type="button" onClick={saveInfo} disabled={savingInfo}>
                {savingInfo ? "Guardando..." : "Guardar cambios"}
              </button>
            )}
          </div>
        </article>
      )}

      {/* CHECKLIST TAB */}
      {activeTab === "checklist" && (
        <article className="panel">
          <div className="panel-head">
            <div><p className="eyebrow">Control</p><h3>Checklist de revisión</h3></div>
          </div>
          {canEdit && (
            <div className="entity-form" style={{ marginBottom: 12 }}>
              <input aria-label="Criterio" placeholder="Criterio de evaluación" value={newCheck.criteria} onChange={(e) => setNewCheck((c) => ({ ...c, criteria: e.target.value }))} />
              <select aria-label="Resultado" value={newCheck.result} onChange={(e) => setNewCheck((c) => ({ ...c, result: e.target.value }))}>
                <option value="">Sin resultado</option>
                {Object.entries(RESULT_LABEL).map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
              </select>
              <input aria-label="Notas" placeholder="Observaciones (opcional)" value={newCheck.notes} onChange={(e) => setNewCheck((c) => ({ ...c, notes: e.target.value }))} />
              <button className="button button-primary" type="button" onClick={addChecklist} disabled={addingCheck || !newCheck.criteria.trim()}>
                <Plus size={14} /> {addingCheck ? "Agregando..." : "Agregar criterio"}
              </button>
              <p className="form-status">Un criterio agregado no se puede editar: registra el resultado al agregarlo.</p>
            </div>
          )}
          {review.checklist_items.length === 0 ? (
            <div className="empty-state">Sin criterios en el checklist.</div>
          ) : (
            <div className="table-like">
              <div className="table-row table-head !grid-cols-[minmax(0,1.4fr)_140px_minmax(0,1fr)] max-[760px]:!hidden">
                <span>Criterio</span><span>Resultado</span><span>Notas</span>
              </div>
              {review.checklist_items.map((item) => (
                <div className="table-row items-center !grid-cols-[minmax(0,1.4fr)_140px_minmax(0,1fr)] max-[760px]:!grid-cols-[minmax(0,1fr)]" key={item.id}>
                  <span>{item.criteria}</span>
                  <span>{item.result ? RESULT_LABEL[item.result] ?? item.result : "Sin resultado"}</span>
                  <span className="muted-small">{item.notes || "—"}</span>
                </div>
              ))}
            </div>
          )}
        </article>
      )}

      {/* FINDINGS TAB */}
      {activeTab === "findings" && (
        <article className="panel">
          <div className="panel-head">
            <div><p className="eyebrow">Hallazgos</p><h3>Vulnerabilidades y observaciones</h3></div>
            <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>{review.findings.length} total</span>
          </div>

          {requested && !destination && <p role="alert">El hallazgo solicitado ya no está disponible.</p>}
          {/* Add finding form */}
          {canEdit && (
            <div className="campos-linea">
              <select aria-label="Severidad" value={newFinding.severity} onChange={(e) => setNewFinding((f) => ({ ...f, severity: e.target.value }))} style={{ minWidth: 110 }}>
                {["critical","high","medium","low","info"].map((s) => <option key={s} value={s}>{getSeverityLabel(s)}</option>)}
              </select>
              <input value={newFinding.title} onChange={(e) => setNewFinding((f) => ({ ...f, title: e.target.value }))} placeholder="Título del hallazgo" aria-label="Título del hallazgo" style={{ flex: "1 1 200px", minWidth: 0 }} />
              <input value={newFinding.evidence_url} onChange={(e) => setNewFinding((f) => ({ ...f, evidence_url: e.target.value }))} placeholder="URL evidencia (opcional)" aria-label="URL de la evidencia" style={{ flex: "1 1 160px", minWidth: 0 }} />
              <button className="button button-primary button-sm" type="button" onClick={addFinding} disabled={addingFinding || !newFinding.title}>
                <Plus size={14} /> Agregar
              </button>
            </div>
          )}

          {review.findings.length === 0 ? (
            <div className="empty-state">Sin hallazgos registrados.</div>
          ) : (
            <div className="table-like">
              <div className="table-row table-head !grid-cols-[110px_minmax(0,1fr)_170px_130px_110px] max-[1200px]:!hidden">
                <span>Severidad</span><span>Título</span><span>Estado</span><span>Ticket</span><span>Acción</span>
              </div>
              {review.findings.map((finding) => (
                <div key={finding.id} ref={requested === finding.id ? selectedFinding : null}
                  tabIndex={requested === finding.id ? -1 : undefined}
                  className={requested === finding.id ? "rounded-lg ring-2 ring-[var(--primary)]" : undefined}
                  style={{ display: "flex", flexDirection: "column", borderBottom: "1px solid var(--line)", padding: "8px 0" }}>
                  <div className="table-row items-center !grid-cols-[110px_minmax(0,1fr)_170px_130px_110px] max-[1200px]:!grid-cols-[minmax(0,1fr)]">
                    <span><span className={`badge ${SEVERITY_BADGE[finding.severity] ?? "badge-draft"}`}>{getSeverityLabel(finding.severity)}</span></span>
                    <span style={{ fontWeight: 500, fontSize: "0.88rem" }}>#{finding.id} · {finding.title}</span>
                    <span>
                      <select aria-label={`Estado de ${finding.title}`} disabled={!canEdit} value={finding.status} onChange={(e) => {
                        const updated = { ...finding, status: e.target.value };
                        editReview((r) => ({ ...r, findings: r.findings.map((f) => f.id === finding.id ? updated : f) }));
                        patchFinding(updated, finding.status);
                      }} style={{ width: "100%", minHeight: 40 }}>
                        {FINDING_STATUS.map((s) => <option key={s} value={s}>{getFindingStatusLabel(s)}</option>)}
                      </select>
                    </span>
                    <span>
                      {ticketsError ? <span className="muted-small">Sin datos de tickets</span> : tickets.some((t) => t.finding_id === finding.id)
                        ? <span className="badge badge-active" style={{ fontSize: "0.7rem" }}>Ticket creado</span>
                        : (finding.severity === "critical" || finding.severity === "high") && (
                          <button className="button button-secondary button-sm" type="button" onClick={() => createTicket(finding)}>Crear ticket</button>
                        )
                      }
                    </span>
                    <span>
                      {finding.evidence_url && <a className="button button-ghost button-sm" href={finding.evidence_url} target="_blank" rel="noreferrer">Evidencia</a>}
                    </span>
                  </div>
                  <LinkedTasks kind="finding" id={finding.id} expanded={requested === finding.id} />
                  {finding.description && (
                    <p style={{ color: "var(--muted)", fontSize: "0.8rem", margin: "4px 0 0 0", paddingLeft: 8 }}>{finding.description}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </article>
      )}

      {/* RECOMMENDATIONS TAB */}
      {activeTab === "recommendations" && (
        <article className="panel">
          <div className="panel-head"><div><p className="eyebrow">Remediación</p><h3>Recomendaciones</h3></div></div>

          {/* Add recommendation form */}
          {canEdit && (
            <div className="campos-linea">
              <input value={newRec.recommendation} onChange={(e) => setNewRec((r) => ({ ...r, recommendation: e.target.value }))} placeholder="Descripción de la recomendación" aria-label="Recomendación" style={{ flex: "1 1 240px", minWidth: 0 }} />
              <select aria-label="Responsable" style={{ flex: "1 1 160px", minWidth: 0, maxWidth: "100%" }} value={newRec.owner_user_id} onChange={(e) => setNewRec((r) => ({ ...r, owner_user_id: e.target.value }))}>
                <option value="">Responsable</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
              <input type="date" aria-label="Fecha límite" value={newRec.due_date} onChange={(e) => setNewRec((r) => ({ ...r, due_date: e.target.value }))} />
              <button className="button button-primary button-sm" type="button" onClick={addRecommendation} disabled={addingRec || !newRec.recommendation}>
                <Plus size={14} /> Agregar
              </button>
            </div>
          )}

          {review.recommendations.length === 0 ? (
            <div className="empty-state">Sin recomendaciones.{canEdit && " Agrega acciones de remediación."}</div>
          ) : (
            <div className="table-like">
              <div className="table-row table-head table-row-wide">
                <span>Recomendación</span><span>Responsable</span><span>Fecha límite</span><span>Estado</span>
              </div>
              {review.recommendations.map((item) => (
                <div className="table-row table-row-wide" key={item.id}>
                  <span style={{ fontSize: "0.85rem" }}>{item.recommendation}</span>
                  <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>{userName(item.owner_user_id)}</span>
                  <span style={{ color: item.due_date && item.due_date.slice(0, 10) < new Date().toLocaleDateString("en-CA") && item.status !== "completed" && item.status !== "cancelled" ? "var(--danger)" : "var(--muted)", fontSize: "0.82rem" }}>
                    {item.due_date?.slice(0, 10) || "—"}
                  </span>
                  <span><span className={`badge ${getStatusBadgeClass(item.status)}`}>{getRecommendationStatusLabel(item.status)}</span></span>
                </div>
              ))}
            </div>
          )}
        </article>
      )}

      {/* ATTACHMENTS TAB */}
      {activeTab === "attachments" && (
        <article className="panel">
          <div className="panel-head"><div><p className="eyebrow">Evidencia</p><h3>Archivos adjuntos</h3></div></div>

          {canEdit && (
            <div className="campos-linea">
              <input value={newAttach.filename} onChange={(e) => setNewAttach((a) => ({ ...a, filename: e.target.value }))} placeholder="Nombre del archivo" aria-label="Nombre del archivo" style={{ flex: "1 1 180px", minWidth: 0 }} />
              <input value={newAttach.file_url} onChange={(e) => setNewAttach((a) => ({ ...a, file_url: e.target.value }))} placeholder="URL (https://...)" aria-label="URL del archivo" style={{ flex: "1 1 240px", minWidth: 0 }} />
              <button className="button button-primary button-sm" type="button" onClick={addAttachment} disabled={addingAttach || !newAttach.file_url || !newAttach.filename}>
                <Plus size={14} /> Agregar
              </button>
            </div>
          )}

          {review.attachments.length === 0 ? (
            <div className="empty-state">Sin evidencia adjunta.{canEdit && " Agrega URLs de archivos o capturas."}</div>
          ) : (
            <div className="table-like">
              <div className="table-row table-head table-row-wide"><span>Archivo</span><span>URL</span><span>Fecha</span><span>Acción</span></div>
              {review.attachments.map((item) => (
                <div className="table-row table-row-wide" key={item.id}>
                  <span style={{ fontWeight: 500 }}>{item.filename}</span>
                  <span style={{ color: "var(--muted)", fontSize: "0.82rem", wordBreak: "break-all" }}>{item.file_url}</span>
                  <span style={{ color: "var(--muted)", fontSize: "0.78rem" }}>{item.uploaded_at?.slice(0, 10)}</span>
                  <span><a className="button button-ghost button-sm" href={item.file_url} target="_blank" rel="noreferrer">Abrir</a></span>
                </div>
              ))}
            </div>
          )}
        </article>
      )}

      {/* TICKETS TAB */}
      {activeTab === "tickets" && (
        <article className="panel">
          <div className="panel-head"><div><p className="eyebrow">Soporte</p><h3>Tickets generados</h3></div><span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>{ticketsError ? "—" : `${tickets.length} tickets`}</span></div>
          {ticketsError ? (
            <p className="form-error" role="alert">No se pudieron cargar los tickets de esta revisión.</p>
          ) : tickets.length === 0 ? (
            <div className="empty-state">Sin tickets. Los tickets se generan desde hallazgos críticos/altos.</div>
          ) : (
            <div className="table-like">
              <div className="table-row table-head table-row-wide"><span>ID</span><span>Título</span><span>Prioridad</span><span>Estado</span></div>
              {tickets.map((ticket) => (
                <div className="table-row table-row-wide" key={ticket.id}>
                  <span>#{ticket.id}</span>
                  <span style={{ fontSize: "0.88rem" }}>{ticket.title}</span>
                  <span><span className={`badge ${getStatusBadgeClass(ticket.priority)}`}>{getSeverityLabel(ticket.priority)}</span></span>
                  <span><span className={`badge ${getStatusBadgeClass(ticket.status)}`}>{getTicketStatusLabel(ticket.status)}</span></span>
                </div>
              ))}
            </div>
          )}
        </article>
      )}
    </section>
  );
}
