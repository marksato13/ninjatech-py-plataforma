import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { LinkedTasks } from "@/components/tasks/linked-tasks";
import {
  createReviewFinding,
  createTicketFromFinding,
  getSecurityReview,
  patchReviewFinding,
  type ReviewFindingItem,
  type SecurityReviewDetail,
  type SupportTicketItem,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getFindingStatusLabel, getSeverityLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";

const SEVERITY_BADGE: Record<string, string> = {
  critical: "badge-rejected",
  high:     "badge-pending",
  medium:   "badge-draft",
  low:      "badge-active",
  info:     "badge-info",
};

// FindingStatus (app/db/models/enums.py)
const FINDING_STATUS = ["open", "in_progress", "resolved", "accepted"];

export const EMPTY_FINDING = { severity: "medium", title: "", evidence_url: "", recommendation: "", create_ticket: false };

type Props = {
  review: SecurityReviewDetail;
  tickets: SupportTicketItem[];
  ticketsError: boolean;
  canEdit: boolean;
  /** Hallazgo pedido en la dirección (`?hallazgo=`): se resalta y recibe el foco. */
  requested: number | null;
  draft: typeof EMPTY_FINDING;
  setDraft: Dispatch<SetStateAction<typeof EMPTY_FINDING>>;
  editReview: (change: (review: SecurityReviewDetail) => SecurityReviewDetail) => void;
};

export function ReviewFindings({ review, tickets, ticketsError, canEdit, requested, draft, setDraft, editReview }: Props) {
  const queryClient = useQueryClient();
  const selectedFinding = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [ticketFor, setTicketFor] = useState<number | null>(null);
  // La misma regla que aplica el servidor al crear el hallazgo.
  const needsFollowUp = draft.severity === "critical" || draft.severity === "high";
  const lacksFollowUp = needsFollowUp && !draft.recommendation.trim() && !draft.create_ticket;

  const destination = review.findings.find((item) => item.id === requested);
  useEffect(() => {
    if (!selectedFinding.current) return;
    selectedFinding.current.focus({ preventScroll: true });
    selectedFinding.current.scrollIntoView({ block: "center" });
  }, [destination?.id]);

  async function add() {
    if (!draft.title || lacksFollowUp) return;
    setAdding(true);
    try {
      const recommendation = needsFollowUp ? draft.recommendation.trim() : "";
      const withTicket = needsFollowUp && draft.create_ticket;
      const created = await createReviewFinding(review.id, {
        severity: draft.severity,
        title: draft.title,
        evidence_url: draft.evidence_url || null,
        ...(recommendation ? { recommendation } : {}),
        ...(withTicket ? { create_ticket: true, ticket_priority: draft.severity, ticket_category: "security" } : {}),
      });
      editReview((r) => ({ ...r, findings: [...r.findings, created] }));
      setDraft(EMPTY_FINDING);
      notifySuccess("Hallazgo agregado");
      if (withTicket) void queryClient.invalidateQueries({ queryKey: QK.tickets({}) });
      if (recommendation) {
        // El alta devuelve solo el hallazgo. Si esta lectura falla, el hallazgo ya quedó guardado.
        const saved = await getSecurityReview(review.id).catch(() => null);
        if (saved) editReview((r) => ({ ...r, recommendations: saved.recommendations }));
      }
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setAdding(false);
    }
  }

  async function patchFinding(finding: ReviewFindingItem, previousStatus: string) {
    const replace = (change: Partial<ReviewFindingItem>) =>
      editReview((r) => ({ ...r, findings: r.findings.map((f) => f.id === finding.id ? { ...f, ...change } : f) }));
    try {
      replace(await patchReviewFinding(finding.id, { status: finding.status }));
    } catch (err) {
      replace({ status: previousStatus });
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    }
  }

  async function createTicket(finding: ReviewFindingItem) {
    setTicketFor(finding.id);
    try {
      const ticket = await createTicketFromFinding(finding.id, { priority: finding.severity === "critical" ? "critical" : "high", category: "security" });
      queryClient.setQueryData<SupportTicketItem[]>(QK.tickets({}), (current = []) => [...current, ticket]);
      notifySuccess("Ticket creado", `#${ticket.id}: ${ticket.title}`);
    } catch (err) {
      notifyError("No se pudo crear ticket", err instanceof Error ? err.message : undefined);
    } finally {
      setTicketFor(null);
    }
  }

  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Hallazgos</p><h3>Vulnerabilidades y observaciones</h3></div>
        <span className="muted-small">{review.findings.length} total</span>
      </div>

      {requested && !destination && <p role="alert">El hallazgo solicitado ya no está disponible.</p>}
      {canEdit && (
        <div className="campos-linea">
          <label className="form-field !min-w-[110px]">Severidad
            <select value={draft.severity} onChange={(e) => setDraft((f) => ({ ...f, severity: e.target.value }))}>
              {["critical","high","medium","low","info"].map((s) => <option key={s} value={s}>{getSeverityLabel(s)}</option>)}
            </select>
          </label>
          <label className="form-field !min-w-0 !flex-[1_1_200px]">Título del hallazgo
            <input value={draft.title} onChange={(e) => setDraft((f) => ({ ...f, title: e.target.value }))} />
          </label>
          <label className="form-field !min-w-0 !flex-[1_1_160px]">Dirección de la evidencia (opcional)
            <input value={draft.evidence_url} placeholder="https://…" onChange={(e) => setDraft((f) => ({ ...f, evidence_url: e.target.value }))} />
          </label>
          {needsFollowUp && (
            <>
              <label className="form-field !min-w-0 !flex-[1_1_240px]">Recomendación para corregirlo
                <input value={draft.recommendation} aria-describedby="hallazgo-seguimiento" aria-invalid={lacksFollowUp && Boolean(draft.title)} onChange={(e) => setDraft((f) => ({ ...f, recommendation: e.target.value }))} />
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={draft.create_ticket} onChange={(e) => setDraft((f) => ({ ...f, create_ticket: e.target.checked }))} />
                Crear ticket
              </label>
            </>
          )}
          <button className="button button-primary button-sm" type="button" onClick={add} disabled={adding || !draft.title || lacksFollowUp}>
            <Plus size={14} /> Agregar
          </button>
          {needsFollowUp && (
            <p id="hallazgo-seguimiento" className={`${lacksFollowUp && draft.title ? "form-error" : "form-hint"} !basis-full`}>
              Un hallazgo crítico o alto necesita una recomendación, un ticket o ambos.
            </p>
          )}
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
              className={`flex flex-col border-0 border-b border-solid border-[var(--line)] py-2 ${requested === finding.id ? "rounded-lg ring-2 ring-[var(--primary)]" : ""}`}>
              <div className="table-row items-center !grid-cols-[110px_minmax(0,1fr)_170px_130px_110px] max-[1200px]:!grid-cols-[minmax(0,1fr)]">
                <span><span className={`badge ${SEVERITY_BADGE[finding.severity] ?? "badge-draft"}`}>{getSeverityLabel(finding.severity)}</span></span>
                <span className="text-[0.88rem] font-medium">#{finding.id} · {finding.title}</span>
                <span>
                  <select aria-label={`Estado de ${finding.title}`} disabled={!canEdit} value={finding.status} onChange={(e) => {
                    const updated = { ...finding, status: e.target.value };
                    editReview((r) => ({ ...r, findings: r.findings.map((f) => f.id === finding.id ? updated : f) }));
                    patchFinding(updated, finding.status);
                  }} className="!min-h-10 !w-full">
                    {FINDING_STATUS.map((s) => <option key={s} value={s}>{getFindingStatusLabel(s)}</option>)}
                  </select>
                </span>
                <span>
                  {ticketsError ? <span className="muted-small">Sin datos de tickets</span> : tickets.some((t) => t.finding_id === finding.id)
                    ? <span className="badge badge-active !text-[0.7rem]">Ticket creado</span>
                    : (finding.severity === "critical" || finding.severity === "high") && (
                      <button className="button button-secondary button-sm" type="button" disabled={ticketFor === finding.id} onClick={() => createTicket(finding)}>Crear ticket</button>
                    )
                  }
                </span>
                <span>
                  {finding.evidence_url && <a className="button button-ghost button-sm" href={finding.evidence_url} target="_blank" rel="noreferrer">Evidencia</a>}
                </span>
              </div>
              <LinkedTasks kind="finding" id={finding.id} expanded={requested === finding.id} />
              {finding.description && (
                <p className="muted-small !mt-1 !mb-0 !pl-2">{finding.description}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
