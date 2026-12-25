"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, MessageSquareWarning, Pencil, Plus, Send, Trash2 } from "lucide-react";

import {
  abrirVersionRequisitos,
  crearRequisito,
  decidirRequisitos,
  editarRequisito,
  editarResumenRequisitos,
  enviarRequisitos,
  getRequisitos,
  quitarBorradorRequisitos,
  quitarRequisito,
  type EstadoVersion,
  type ProjectEvidence,
  type Requisito,
  type RequisitoInput,
  type TipoRequisito,
  type VersionRequisitos,
  type VistaRequisitos,
} from "@/lib/api";
import { getRequirementApproval, saveRequirementApproval, type RequirementApprovalSelection } from "@/lib/api/requisitos";
import { askReason, confirmAction, confirmApprove, confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { EvidenceLink, useProjectEvidence } from "@/components/proyectos/evidencias";
import { Modal } from "@/components/ui/modal";
import { LoadingState } from "@/components/ui/query-state";

/**
 * Levantamiento de requisitos. Qué botones salen lo decide la API
 * (`can_write`, `can_send`, `can_decide`) y el estado de la versión.
 */

const ESTADO: Record<EstadoVersion, { texto: string; clase: string }> = {
  borrador: { texto: "Borrador", clase: "badge-draft" },
  enviado: { texto: "Esperando respuesta", clase: "badge-pending" },
  aprobado: { texto: "Aprobada", clase: "badge-approved" },
  observado: { texto: "Observada", clase: "badge-rejected" },
};

const TIPOS: { clave: TipoRequisito; grupo: string; uno: string }[] = [
  { clave: "funcional", grupo: "Qué hará el sistema", uno: "Función del sistema" },
  { clave: "no_funcional", grupo: "Cómo debe comportarse", uno: "Condición de calidad" },
  { clave: "regla", grupo: "Reglas del negocio", uno: "Regla del negocio" },
  { clave: "fuera", grupo: "Fuera de esta entrega", uno: "Fuera de esta entrega" },
];

const VACIO: RequisitoInput = { kind: "funcional", title: "", detail: "", priority: "imprescindible", source_note: "" };

const texto: React.CSSProperties = { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" };
const campo: React.CSSProperties = { display: "grid", gap: 4, minWidth: 0 };
const fila: React.CSSProperties = {
  display: "grid",
  gap: 8,
  padding: 14,
  border: "1px solid var(--line)",
  borderRadius: 12,
  background: "var(--panel-strong)",
  minWidth: 0,
};

const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("es-PE", { day: "numeric", month: "short", year: "numeric" }) : "";

function Insignia({ v }: { v: VersionRequisitos }) {
  const cuando = v.status === "enviado" ? v.sent_at : v.decided_at;
  return (
    <span className={`badge ${ESTADO[v.status].clase}`}>
      {ESTADO[v.status].texto}
      {cuando ? ` · ${fecha(cuando)}` : ""}
    </span>
  );
}

function Contenido({ v, evidenceByCode, acciones }: {
  v: VersionRequisitos;
  evidenceByCode: Map<string, ProjectEvidence[]>;
  acciones?: (i: Requisito) => React.ReactNode;
}) {
  return (
    <div style={{ display: "grid", gap: 14, minWidth: 0 }}>
      {v.summary ? <p className="doc-summary" style={texto}>{v.summary}</p> : null}
      {v.client_note ? (
        <div style={{ display: "flex", gap: 6, alignItems: "flex-start", minWidth: 0 }}>
          <MessageSquareWarning size={14} style={{ flexShrink: 0, marginTop: 3 }} aria-hidden="true" />
          <p className="doc-summary" style={{ ...texto, minWidth: 0 }}>«{v.client_note}»</p>
        </div>
      ) : null}
      {TIPOS.map(({ clave, grupo }) => {
        const items = v.items.filter((i) => i.kind === clave);
        if (!items.length) return null;
        return (
          <div key={clave} style={{ display: "grid", gap: 8, minWidth: 0 }}>
            <p className="card-label" style={{ margin: 0 }}>{grupo}</p>
            {items.map((i) => (
              <div key={i.id} style={fila}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "flex-start", minWidth: 0 }}>
                  <strong style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    <span className="muted-small" style={{ marginRight: 6 }}>{i.code}</span>
                    {i.title}
                  </strong>
                  {clave !== "fuera" && i.priority === "despues" ? <span className="badge badge-draft">Para después</span> : null}
                </div>
                {i.detail ? <p className="doc-summary" style={texto}>{i.detail}</p> : null}
                {i.source_note ? <p className="muted-small" style={texto}>Nota interna: {i.source_note}</p> : null}
                {evidenceByCode.has(i.code) && (
                  <ul className="m-0 flex min-w-0 list-none flex-wrap gap-x-4 p-0">
                    {evidenceByCode.get(i.code)?.map((evidence) => (
                      <li key={evidence.id} className="min-w-0 max-w-full"><EvidenceLink evidence={evidence} compact /></li>
                    ))}
                  </ul>
                )}
                {acciones?.(i)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function ApprovalSettings({ projectId }: { projectId: number }) {
  const cache = useQueryClient();
  const queryKey = QK.requirementApproval(projectId);
  const config = useQuery({ queryKey, queryFn: ({ signal }) => getRequirementApproval(projectId, signal) });
  const [selection, setSelection] = useState<RequirementApprovalSelection | null>(null);
  const save = useMutation({
    mutationFn: (input: RequirementApprovalSelection) => saveRequirementApproval(projectId, input),
    onSuccess: async (updated) => {
      await cache.cancelQueries({ queryKey });
      cache.setQueryData(queryKey, updated);
      setSelection(null);
      await Promise.all([
        cache.invalidateQueries({ queryKey }),
        cache.invalidateQueries({ queryKey: QK.levantamiento(projectId) }),
        cache.invalidateQueries({ queryKey: QK.projectPlan(projectId) }),
        cache.invalidateQueries({ queryKey: QK.tracking(projectId) }),
      ]);
      notifySuccess("Aprobación de requisitos configurada");
    },
    onError: (error) => notifyError("No se pudo guardar la configuración", error.message),
  });

  const current = config.data;
  const draft = selection ?? current;
  const changed = current && draft && (current.phase !== draft.phase || current.representative_id !== draft.representative_id);

  async function submit() {
    if (!current || !draft || !changed || save.isPending || config.isError) return;
    if (current.phase !== null && draft.phase === null) {
      const confirmed = await confirmAction({
        title: "¿Desactivar la aprobación obligatoria?",
        text: "La etapa dejará de exigir la aprobación de requisitos en el portal.",
        confirmText: "Desactivar",
      });
      if (!confirmed) return;
    } else if (current.representative_id !== null && current.representative_id !== draft.representative_id) {
      const confirmed = await confirmAction({
        title: "¿Cambiar el representante del cliente?",
        text: "La cuenta anterior dejará de poder responder a la versión enviada.",
        confirmText: "Cambiar representante",
      });
      if (!confirmed) return;
    }
    save.mutate({ phase: draft.phase, representative_id: draft.representative_id });
  }

  return (
    <section className="grid min-w-0 gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3">
      <h4 className="m-0 font-semibold">Aprobación de requisitos en el portal</h4>
      {config.isPending && <p className="muted-small m-0" role="status">Cargando configuración…</p>}
      {config.isError && (
        <div className="grid justify-items-start gap-2">
          <p className="form-error m-0" role="alert">No se pudo cargar la configuración de aprobación.</p>
          <button className="button button-secondary" type="button" disabled={config.isFetching}
            onClick={() => void config.refetch()}>Reintentar</button>
        </div>
      )}
      {!config.isError && current && draft && (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <fieldset className="grid min-w-0 gap-3" disabled={save.isPending}>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label style={campo}>
                <span>Etapa que requiere aprobación</span>
                <select value={draft.phase ?? ""} onChange={(event) => {
                  const phase = event.target.value || null;
                  setSelection({ phase, representative_id: phase ? draft.representative_id : null });
                }}>
                  <option value="">Sin aprobación obligatoria</option>
                  {draft.phase !== null && !current.phases.some(({ key }) => key === draft.phase) &&
                    <option value={draft.phase} disabled>Etapa anterior no disponible</option>}
                  {current.phases.map((phase) => <option key={phase.key} value={phase.key}>{phase.label}</option>)}
                </select>
              </label>
              <label style={campo}>
                <span>Representante del cliente</span>
                <select value={draft.representative_id ?? ""} disabled={draft.phase === null} onChange={(event) => {
                  const value = event.target.value;
                  setSelection({ phase: draft.phase, representative_id: value === "" ? null : Number(value) });
                }}>
                  <option value="">Sin representante designado</option>
                  {draft.representative_id !== null && !current.candidates.some(({ id }) => id === draft.representative_id) &&
                    <option value={draft.representative_id} disabled>Cuenta anterior no disponible</option>}
                  {current.candidates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
            </div>
            {!current.phases.length && <p className="muted-small m-0">No hay etapas disponibles para exigir aprobación.</p>}
            {!current.candidates.length && <p className="muted-small m-0">No hay cuentas del cliente disponibles.</p>}
            <div className="panel-actions">
              <button className="button button-secondary" type="submit" disabled={!changed}>
                {save.isPending ? "Guardando…" : "Guardar configuración"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}

function approvalMessage(vista: VistaRequisitos, mode: "equipo" | "cliente", canRespond: boolean) {
  if (mode === "equipo" && vista.approval?.status === "unassigned") {
    return "Pendiente de designar al representante del cliente.";
  }
  if (vista.versions[0]?.status !== "enviado") {
    return mode === "equipo" && vista.approval?.status === "pending"
      ? "Envía una versión al representante para obtener la aprobación requerida."
      : null;
  }
  if (!vista.approval) return canRespond ? "Léelos y dinos si es lo que necesitas o qué cambiarías." : null;
  if (canRespond) return "Revisa esta versión. Puedes aprobarla o pedir cambios.";
  return mode === "equipo"
    ? "Esperando la respuesta del representante del cliente en el portal."
    : "Solo el representante designado para este proyecto puede responder.";
}

export function Requisitos({ projectId, modo }: { projectId: number; modo: "equipo" | "cliente" }) {
  const queryClient = useQueryClient();
  const clave = QK.levantamiento(projectId);
  const [editando, setEditando] = useState<Requisito | null>(null);
  const [form, setForm] = useState<RequisitoInput | null>(null);
  const [resumen, setResumen] = useState<string | null>(null);
  // Versión sobre la que se abrió un formulario: si deja de ser la actual, no se muestra.
  const [versionForm, setVersionForm] = useState<number | null>(null);

  const { data: vista, isLoading, error, refetch } = useQuery<VistaRequisitos>({
    queryKey: clave,
    queryFn: () => getRequisitos(projectId),
    enabled: Number.isFinite(projectId) && projectId > 0,
  });

  const evidence = useProjectEvidence(projectId, modo);

  // Todas las acciones devuelven la vista completa. Si fallan, se vuelve a leer:
  // lo normal es que otra persona haya enviado o respondido entre medias.
  const accion = useMutation({
    mutationFn: ({ hacer }: { hacer: () => Promise<VistaRequisitos>; hecho: string; alTerminar?: () => void }) => hacer(),
    onSuccess: (v, { hecho, alTerminar }) => {
      queryClient.setQueryData(clave, v);
      queryClient.invalidateQueries({ queryKey: QK.acceptanceCoverage(projectId) });
      // Un código borrado puede volver a usarse: las evidencias guardadas apuntarían a otro requisito.
      queryClient.resetQueries({ queryKey: QK.projectEvidence(projectId) });
      if (modo === "equipo") queryClient.invalidateQueries({ queryKey: QK.acceptance(projectId) });
      if (v.approval) {
        void queryClient.invalidateQueries({ queryKey: QK.projectPlan(projectId) });
        void queryClient.invalidateQueries({ queryKey: QK.tracking(projectId) });
      }
      notifySuccess(hecho);
      alTerminar?.();
    },
    onError: (err) => {
      queryClient.invalidateQueries({ queryKey: clave });
      notifyError("No se pudo completar", err instanceof Error ? err.message : undefined);
    },
  });
  const ocupado = accion.isPending;

  if (isLoading) return <LoadingState>Cargando requisitos…</LoadingState>;
  if (error && !vista) {
    return (
      <div className="panel" style={{ display: "grid", gap: 10, justifyItems: "start" }}>
        <p className="form-error" role="alert">No se pudieron cargar los requisitos.</p>
        <button className="button button-secondary" type="button" onClick={() => refetch()}>Reintentar</button>
      </div>
    );
  }
  if (!vista) return null;

  const evidenceByCode = new Map<string, ProjectEvidence[]>();
  const linkedEvidence = evidence.query.isError ? [] : evidence.items ?? [];
  for (const item of linkedEvidence) {
    if (!item.requirement_code) continue;
    const linked = evidenceByCode.get(item.requirement_code);
    if (linked) linked.push(item);
    else evidenceByCode.set(item.requirement_code, [item]);
  }

  const [actual, ...anteriores] = vista.versions;
  // En el portal, un proyecto sin nada enviado no muestra la sección.
  if (modo === "cliente" && !actual) return null;
  const escribible = vista.can_write && actual?.status === "borrador";
  const puedeAbrir = vista.can_write && (!actual || actual.status === "aprobado" || actual.status === "observado");
  const canRespond = modo === "cliente" && vista.can_decide && actual?.status === "enviado";
  const waitingMessage = approvalMessage(vista, modo, canRespond);

  const formVigente = escribible && versionForm === actual?.id;

  const cerrarForm = () => { setForm(null); setEditando(null); };

  function guardar() {
    if (!form || !actual) return;
    const { kind, ...resto } = {
      ...form,
      title: form.title.trim(),
      detail: form.detail?.trim() || null,
      source_note: form.source_note?.trim() || null,
    };
    const id = editando?.id;
    accion.mutate({
      hacer: () => (id ? editarRequisito(id, resto) : crearRequisito(actual.id, { kind, ...resto })),
      hecho: id ? "Requisito guardado" : "Requisito añadido",
      alTerminar: cerrarForm,
    });
  }

  async function enviarVersion(v: VersionRequisitos) {
    const ok = await confirmAction({
      title: `¿Enviar la versión ${v.number} al cliente?`,
      text: "El cliente la verá en su portal. Después no se puede editar: los cambios irán en otra versión.",
      confirmText: "Enviar al cliente",
    });
    if (ok) accion.mutate({ hacer: () => enviarRequisitos(v.id), hecho: "Requisitos enviados" });
  }

  async function aprobar(v: VersionRequisitos) {
    const ok = await confirmApprove({
      title: "¿Esto es lo que necesitas?",
      text: `La versión ${v.number} quedará aprobada como base del proyecto.`,
      confirmText: "Aprobar requisitos",
    });
    if (ok) accion.mutate({ hacer: () => decidirRequisitos(v.id, "aprobado", null), hecho: "Requisitos aprobados" });
  }

  async function observar(v: VersionRequisitos) {
    const nota = await askReason({
      title: "¿Qué hay que cambiar?",
      text: "El equipo preparará otra versión con tus cambios.",
      placeholder: "Por ejemplo: falta poder imprimir el programa del día",
      confirmText: "Enviar observación",
    });
    if (nota !== null) accion.mutate({ hacer: () => decidirRequisitos(v.id, "observado", nota), hecho: "Observación enviada" });
  }

  async function quitarItem(i: Requisito) {
    if (await confirmDelete({ title: `¿Quitar ${i.code}?`, text: "Se quita de este borrador.", confirmText: "Quitar" })) {
      accion.mutate({ hacer: () => quitarRequisito(i.id), hecho: "Requisito quitado" });
    }
  }

  async function descartar(v: VersionRequisitos) {
    const ok = await confirmDelete({
      title: `¿Descartar el borrador de la versión ${v.number}?`,
      text: "Se pierde lo escrito en este borrador. Las versiones ya enviadas no cambian.",
      confirmText: "Descartar",
    });
    if (ok) accion.mutate({ hacer: () => quitarBorradorRequisitos(v.id), hecho: "Borrador descartado" });
  }

  return (
    <article className="panel" style={{ display: "grid", gap: 14, minWidth: 0 }}>
      <div className="panel-head" style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "flex-start" }}>
        <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
          <h3 style={{ margin: 0 }}>{modo === "cliente" ? "Lo que vamos a construir" : "Requisitos del proyecto"}</h3>
          {actual ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              <span className="muted-small">Versión {actual.number}</span>
              <Insignia v={actual} />
            </div>
          ) : null}
        </div>
        {puedeAbrir ? (
          <button
            className="button button-primary"
            type="button"
            disabled={ocupado}
            onClick={() => accion.mutate({ hacer: () => abrirVersionRequisitos(projectId), hecho: "Borrador creado" })}
          >
            <Plus size={14} aria-hidden="true" /> {actual ? "Preparar otra versión" : "Empezar levantamiento"}
          </button>
        ) : null}
        {escribible ? (
          <button className="button button-primary" type="button" disabled={ocupado} onClick={() => { setVersionForm(actual.id); setEditando(null); setResumen(null); setForm(VACIO); }}>
            <Plus size={14} aria-hidden="true" /> Añadir requisito
          </button>
        ) : null}
      </div>

      {modo === "equipo" && vista.can_send && <ApprovalSettings key={projectId} projectId={projectId} />}

      {waitingMessage && <p className="muted-small m-0">{waitingMessage}</p>}

      {!actual ? (
        <div className="empty-state">Aún no hay requisitos. Escríbelos en un borrador y envíalo para que el cliente lo apruebe.</div>
      ) : (
        <>
          {vista.approved_number !== null && vista.approved_number !== actual.number ? (
            <p className="muted-small" style={{ margin: 0 }}>
              {vista.approval
                ? `Versión anterior aprobada · v${vista.approved_number}`
                : `Sigue vigente la versión ${vista.approved_number}, aprobada, hasta que se apruebe otra.`}
            </p>
          ) : null}
          {escribible && actual.items.length === 0 ? (
            <div className="empty-state">El borrador está vacío. Añade al menos un requisito para poder enviarlo.</div>
          ) : null}

          <Contenido
            v={actual}
            evidenceByCode={evidenceByCode}
            acciones={escribible ? (i) => (
              <div className="panel-actions" style={{ flexWrap: "wrap" }}>
                <button
                  className="button button-secondary button-sm"
                  type="button"
                  aria-label={`Editar ${i.code}`}
                  disabled={ocupado}
                  onClick={() => {
                    setVersionForm(actual.id);
                    setResumen(null);
                    setEditando(i);
                    setForm({ kind: i.kind, title: i.title, detail: i.detail ?? "", priority: i.priority, source_note: i.source_note ?? "" });
                  }}
                >
                  <Pencil size={14} aria-hidden="true" /> Editar
                </button>
                <button className="button button-ghost button-sm" type="button" aria-label={`Quitar ${i.code}`} disabled={ocupado} onClick={() => quitarItem(i)}>
                  <Trash2 size={14} aria-hidden="true" /> Quitar
                </button>
              </div>
            ) : undefined}
          />

          {escribible ? (
            <div className="panel-actions" style={{ flexWrap: "wrap" }}>
              {vista.can_send ? (
                <button className="button button-success" type="button" disabled={ocupado || actual.items.length === 0} onClick={() => enviarVersion(actual)}>
                  <Send size={14} aria-hidden="true" /> Enviar al cliente
                </button>
              ) : (
                <span className="muted-small">Cuando esté listo, un administrador lo envía al cliente.</span>
              )}
              <button className="button button-secondary" type="button" disabled={ocupado} onClick={() => { setVersionForm(actual.id); cerrarForm(); setResumen(actual.summary ?? ""); }}>
                {actual.summary ? "Editar resumen" : "Añadir resumen"}
              </button>
              {vista.can_send ? (
                <button className="button button-ghost" type="button" disabled={ocupado} onClick={() => descartar(actual)}>Descartar borrador</button>
              ) : null}
            </div>
          ) : null}

          {canRespond ? (
            <div className="panel-actions" style={{ flexWrap: "wrap" }}>
              <button className="button button-success" type="button" disabled={ocupado} onClick={() => aprobar(actual)}>
                <CheckCircle2 size={14} aria-hidden="true" /> Aprobar requisitos
              </button>
              <button className="button button-secondary" type="button" disabled={ocupado} onClick={() => observar(actual)}>Pedir cambios</button>
            </div>
          ) : null}
        </>
      )}

      {anteriores.length > 0 ? (
        <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
          <p className="card-label" style={{ margin: 0 }}>Versiones anteriores</p>
          {anteriores.map((v) => (
            <details key={v.id} style={{ minWidth: 0 }}>
              <summary style={{ cursor: "pointer", padding: "6px 0" }}>
                Versión {v.number} <Insignia v={v} />
              </summary>
              <Contenido v={v} evidenceByCode={evidenceByCode} />
            </details>
          ))}
        </div>
      ) : null}

      <Modal isOpen={form !== null && formVigente} title={editando ? `Editar ${editando.code}` : "Nuevo requisito"} onClose={cerrarForm}>
        {form ? (
          <form className="entity-form" onSubmit={(e) => { e.preventDefault(); if (!ocupado) guardar(); }}>
            {editando ? null : (
              <label style={campo}>
                <span className="muted-small">Tipo</span>
                <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as TipoRequisito })}>
                  {TIPOS.map((t) => <option key={t.clave} value={t.clave}>{t.uno}</option>)}
                </select>
              </label>
            )}
            <label style={campo}>
              <span className="muted-small">Requisito</span>
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ver el programa de la semana por día" minLength={3} maxLength={200} required />
            </label>
            <label style={campo}>
              <span className="muted-small">Detalle (opcional)</span>
              <textarea value={form.detail ?? ""} onChange={(e) => setForm({ ...form, detail: e.target.value })} rows={4} maxLength={4000} />
            </label>
            {form.kind === "fuera" ? null : (
              <label style={campo}>
                <span className="muted-small">Prioridad</span>
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as RequisitoInput["priority"] })}>
                  <option value="imprescindible">Imprescindible</option>
                  <option value="despues">Para después</option>
                </select>
              </label>
            )}
            <label style={campo}>
              <span className="muted-small">Nota interna (el cliente no la ve)</span>
              <input value={form.source_note ?? ""} onChange={(e) => setForm({ ...form, source_note: e.target.value })} placeholder="De dónde sale: reunión, audio y minuto" maxLength={500} />
            </label>
            <div className="panel-actions">
              <button className="button button-primary" type="submit" disabled={form.title.trim().length < 3 || ocupado}>
                {ocupado ? "Guardando…" : editando ? "Guardar cambios" : "Añadir requisito"}
              </button>
              <button className="button button-ghost" type="button" onClick={cerrarForm}>Cancelar</button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal isOpen={resumen !== null && formVigente} title="Resumen de la versión" onClose={() => setResumen(null)}>
        <form
          className="entity-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!actual || ocupado) return;
            accion.mutate({
              hacer: () => editarResumenRequisitos(actual.id, resumen?.trim() || null),
              hecho: "Resumen guardado",
              alTerminar: () => setResumen(null),
            });
          }}
        >
          <label style={campo}>
            <span className="muted-small">Qué problema se resuelve y para quién</span>
            <textarea value={resumen ?? ""} onChange={(e) => setResumen(e.target.value)} rows={6} maxLength={4000} />
          </label>
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={ocupado}>{ocupado ? "Guardando…" : "Guardar resumen"}</button>
            <button className="button button-ghost" type="button" onClick={() => setResumen(null)}>Cancelar</button>
          </div>
        </form>
      </Modal>
    </article>
  );
}
