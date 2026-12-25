"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle, XCircle } from "lucide-react";

import { EMPTY_ATTACHMENT, ReviewAttachments } from "@/components/security-reviews/review-attachments";
import { EMPTY_CHECK, ReviewChecklist } from "@/components/security-reviews/review-checklist";
import { EMPTY_FINDING, ReviewFindings } from "@/components/security-reviews/review-findings";
import { ReviewInfo } from "@/components/security-reviews/review-info";
import { EMPTY_RECOMMENDATION, ReviewRecommendations } from "@/components/security-reviews/review-recommendations";
import { ReviewTickets } from "@/components/security-reviews/review-tickets";
import {
  type DashboardUser,
  deleteSecurityReview,
  exportSecurityReviewPdf,
  getSecurityReview,
  getSupportTickets,
  getUsers,
  type SecurityReviewDetail,
  type SupportTicketItem,
  updateSecurityReview,
} from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { getReviewStatusLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { positiveId } from "@/lib/task-evidence";

type TabKey = "info" | "checklist" | "findings" | "recommendations" | "attachments" | "tickets";

const TAB_LABEL: Record<TabKey, string> = {
  info: "Información",
  checklist: "Checklist",
  findings: "Hallazgos",
  recommendations: "Recomendaciones",
  attachments: "Evidencias",
  tickets: "Tickets",
};

function Dato({ icono, alerta = false, children }: { icono: ReactNode; alerta?: boolean; children: ReactNode }) {
  return (
    <div className={`flex items-center gap-1.5 rounded-lg border border-solid border-[var(--line)] px-3.5 py-1.5 text-[0.82rem] ${alerta ? "bg-[rgba(239,68,68,0.10)] font-semibold text-[var(--danger)]" : "bg-[var(--row)] text-[var(--muted)]"}`}>
      {icono}<span>{children}</span>
    </div>
  );
}

export default function SecurityReviewDetailPage() {
  return <Suspense fallback={<p role="status">Cargando revisión…</p>}><ReviewRoute /></Suspense>;
}

function ReviewRoute() {
  const finding = positiveId(useSearchParams().get("hallazgo"));
  return <ReviewDetail key={finding} requested={finding} />;
}

function ReviewDetail({ requested }: { requested: number | null }) {
  const params = useParams();
  const router = useRouter();
  const reviewId = Number(params?.id);
  const currentUser  = getStoredUser();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdmin = isSuperAdmin || currentUser?.role === "admin";
  const queryClient = useQueryClient();
  // Solo lo que se está escribiendo en Información; lo guardado va a la caché.
  const [reviewOverride, setReviewOverride] = useState<SecurityReviewDetail | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>(requested ? "findings" : "info");
  const [savingInfo, setSavingInfo] = useState(false);
  // Lo escrito a medias se conserva al cambiar de pestaña.
  const [checkDraft, setCheckDraft] = useState(EMPTY_CHECK);
  const [findingDraft, setFindingDraft] = useState(EMPTY_FINDING);
  const [recommendationDraft, setRecommendationDraft] = useState(EMPTY_RECOMMENDATION);
  const [attachmentDraft, setAttachmentDraft] = useState(EMPTY_ATTACHMENT);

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

  const [closing, setClosing] = useState(false);

  function editReview(cambio: (r: SecurityReviewDetail) => SecurityReviewDetail) {
    queryClient.setQueryData<SecurityReviewDetail>(QK.review(reviewId), (guardada) => guardada && cambio(guardada));
    // Los listados y sus conteos se vuelven a pedir al abrirlos.
    void queryClient.invalidateQueries({ queryKey: ["reviews"], refetchType: "none" });
    setReviewOverride((previo) => previo && cambio(previo));
  }

  const loading = reviewLoading;
  const activeReview = reviewOverride ?? reviewData ?? null;
  const tickets = allTickets.filter((t) => t.review_id === activeReview?.id);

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
      editReview((r) => ({ ...r, ...updated }));
      setReviewOverride(null);
      notifySuccess("Revisión actualizada");
    } catch (err) {
      notifyError("No se pudo guardar", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingInfo(false);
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
        <div className="flex flex-wrap gap-3">
          <Dato icono={<AlertTriangle size={14} />} alerta={criticalCount > 0}>{criticalCount === 1 ? "1 crítico abierto" : `${criticalCount} críticos abiertos`}</Dato>
          <Dato icono={<XCircle size={14} className="text-[var(--warning)]" />}>{openFindings === 1 ? "1 hallazgo abierto" : `${openFindings} hallazgos abiertos`}</Dato>
          {review.checklist_items.length > 0 && (
            <Dato icono={<CheckCircle size={14} className="text-[var(--success)]" />}>{checklistDone}/{review.checklist_items.length} checklist</Dato>
          )}
        </div>
      )}

      <div className="tab-list">
        {(["info","checklist","findings","recommendations","attachments","tickets"] as TabKey[]).map((tab) => (
          <button key={tab} className={`tab ${activeTab === tab ? "tab-active" : ""}`} onClick={() => setActiveTab(tab)} type="button" aria-pressed={activeTab === tab}>
            {TAB_LABEL[tab]}
            {tab === "findings" && review.findings.length > 0 && <span className="pill !ml-1.5">{review.findings.length}</span>}
            {tab === "tickets" && tickets.length > 0 && <span className="pill !ml-1.5">{tickets.length}</span>}
          </button>
        ))}
      </div>

      {activeTab === "info" && (
        <ReviewInfo review={review} users={users} canEdit={canEdit} saving={savingInfo} userName={userName} onChange={setReviewOverride} onSave={saveInfo} />
      )}
      {activeTab === "checklist" && (
        <ReviewChecklist reviewId={reviewId} items={review.checklist_items} canEdit={canEdit} draft={checkDraft} setDraft={setCheckDraft}
          onAdded={(item) => editReview((r) => ({ ...r, checklist_items: [...r.checklist_items, item] }))} />
      )}
      {activeTab === "findings" && (
        <ReviewFindings review={review} tickets={tickets} ticketsError={ticketsError} canEdit={canEdit} requested={requested}
          draft={findingDraft} setDraft={setFindingDraft} editReview={editReview} />
      )}
      {activeTab === "recommendations" && (
        <ReviewRecommendations reviewId={reviewId} items={review.recommendations} users={users} canEdit={canEdit} userName={userName}
          draft={recommendationDraft} setDraft={setRecommendationDraft}
          onAdded={(item) => editReview((r) => ({ ...r, recommendations: [...r.recommendations, item] }))} />
      )}
      {activeTab === "attachments" && (
        <ReviewAttachments reviewId={reviewId} items={review.attachments} canEdit={canEdit} draft={attachmentDraft} setDraft={setAttachmentDraft}
          onAdded={(item) => editReview((r) => ({ ...r, attachments: [...r.attachments, item] }))} />
      )}
      {activeTab === "tickets" && <ReviewTickets tickets={tickets} failed={ticketsError} />}
    </section>
  );
}
