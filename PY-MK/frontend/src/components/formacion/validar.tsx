"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, ExternalLink, FileText } from "lucide-react";

import {
  getCertificateFileUrl,
  getTeamMatrix,
  getUserCertifications,
  getUserSkills,
  verifyUserCertification,
  verifyUserSkill,
  type UserCertificationItem,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { EmptyState } from "@/components/ui/empty-state";
import { ConMarca } from "@/components/ui/marca-icono";

import { Credencial } from "./credencial";
import s from "./formacion.module.css";
import { Nivel } from "./mis-skills";
import { BATCH_LIMIT, useBatchApproval, type Approval } from "./use-batch-approval";
import { LoadingState } from "@/components/ui/query-state";

function focusSummary(node: HTMLDivElement | null) {
  if (node && document.activeElement === document.body) node.focus();
}

type Vista = { certId: number; url: string; type: string };

/** Rechazar siempre pide motivo: es lo que lee la persona para corregir. */
function Decision({
  pendiente,
  seleccion,
  motivo,
  setMotivo,
  onAprobar,
  onRechazar,
}: {
  pendiente: boolean;
  seleccion: boolean;
  motivo?: string;
  setMotivo: (value?: string) => void;
  onAprobar: () => void;
  onRechazar: (motivo: string) => void;
}) {
  if (motivo !== undefined) {
    return (
      <div className={s.rechazo}>
        <label className="muted-small" style={{ display: "grid", gap: 6 }}>
          Motivo del rechazo
          <textarea
            value={motivo}
            readOnly={pendiente}
            maxLength={500}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="El certificado está ilegible; súbelo en PDF."
          />
        </label>
        <div className={s.actions}>
          <button type="button" className="button button-ghost button-sm" disabled={pendiente} onClick={() => setMotivo()}>
            Cancelar
          </button>
          <button
            type="button"
            className="button button-danger button-sm"
            disabled={pendiente || seleccion || motivo.trim().length < 3}
            onClick={() => onRechazar(motivo.trim())}
          >
            Rechazar
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className={s.actions}>
      <button type="button" className="button button-success button-sm" disabled={pendiente || seleccion} onClick={onAprobar}>
        Validar
      </button>
      <button type="button" className="button button-ghost button-sm" disabled={pendiente} onClick={() => setMotivo("")}>
        Rechazar…
      </button>
    </div>
  );
}

type Props = {
  puedeValidar: boolean;
  puedeValidarCertificaciones: boolean;
  batchViewer?: number;
};

export function Validar({ puedeValidar, puedeValidarCertificaciones, batchViewer }: Props) {
  const [filter, setFilter] = useState("all");
  // Los motivos pertenecen a la bandeja y sobreviven al cambio de filtro.
  const [drafts, setDrafts] = useState<Record<string, string | undefined>>({});
  const qc = useQueryClient();
  const [vista, setVista] = useState<Vista | null>(null);
  const [abriendo, setAbriendo] = useState<number | null>(null);

  const certs = useQuery({ queryKey: [...QK.certifications(), "review", batchViewer], queryFn: getUserCertifications });
  const skills = useQuery({ queryKey: [...QK.userSkills(), "review", batchViewer], queryFn: getUserSkills });
  const equipo = useQuery({ queryKey: [...QK.teamMatrix(), "review", batchViewer], queryFn: getTeamMatrix });
  const personas = new Map((equipo.isSuccess ? equipo.data : []).map((person) => [person.user_id, person]));
  const owner = (id: number) => personas.get(id)?.full_name ?? `Persona #${id}`;
  const canVerifyCert = (id: number) => puedeValidarCertificaciones && (puedeValidar || personas.get(id)?.role === "collaborator");

  const pendientesCert = (certs.data ?? []).filter((c) => c.status === "pending");
  const pendientesSkill = (skills.data ?? []).filter((k) => k.status === "pending");

  const refrescar = () => Promise.all([
    qc.invalidateQueries({ queryKey: QK.certifications() }),
    qc.invalidateQueries({ queryKey: QK.userSkills() }),
    qc.invalidateQueries({ queryKey: QK.pendingApprovals() }),
  ]);
  const alFallar = (e: unknown) => notifyError("No se pudo guardar la decisión", e instanceof Error ? e.message : undefined);

  function cerrarVista() {
    setVista((actual) => {
      if (actual) URL.revokeObjectURL(actual.url);
      return null;
    });
  }

  function clearDraft(key: string) {
    setDrafts(previous => ({ ...previous, [key]: undefined }));
  }

  const decidirCert = useMutation({
    mutationFn: (v: { id: number; status: "approved" | "rejected"; motivo?: string }) =>
      verifyUserCertification(v.id, v.status, v.motivo),
    onSuccess: (c) => {
      clearDraft("cert:" + c.id);
      refrescar();
      if (vista?.certId === c.id) cerrarVista();
      notifySuccess(c.status === "approved" ? "Certificación validada" : "Certificación rechazada");
    },
    onError: alFallar,
  });
  const decidirSkill = useMutation({
    mutationFn: (v: { id: number; status: "approved" | "rejected"; motivo?: string }) =>
      verifyUserSkill(v.id, v.status, v.motivo),
    onSuccess: (k) => {
      clearDraft("skill:" + k.id);
      refrescar();
      notifySuccess(k.status === "approved" ? "Skill validada" : "Skill rechazada");
    },
    onError: alFallar,
  });

  const visible = new Map<string, Approval>();
  const canBatch = Number.isSafeInteger(batchViewer) && (puedeValidar || puedeValidarCertificaciones);
  if (canBatch && certs.isSuccess && skills.isSuccess && equipo.isSuccess) {
    if (filter !== "skill") {
      for (const c of pendientesCert) {
        if (c.user_id === batchViewer || !canVerifyCert(c.user_id) || drafts["cert:" + c.id] !== undefined) continue;
        visible.set(`cert:${c.id}`, {
          kind: "cert", id: c.id, version: JSON.stringify(["cert", c]),
          label: `Certificación · ${c.name} · ${c.issuer || "Sin emisor"} · ${owner(c.user_id)}`,
        });
      }
    }
    if (puedeValidar && filter !== "cert") {
      for (const k of pendientesSkill) {
        if (k.user_id === batchViewer || drafts["skill:" + k.id] !== undefined) continue;
        visible.set(`skill:${k.id}`, {
          kind: "skill", id: k.id, version: JSON.stringify(["skill", k]),
          label: `Habilidad · ${k.skill_name ?? `#${k.skill_id}`} · Nivel ${k.level || "sin indicar"} · ${owner(k.user_id)}`,
        });
      }
    }
  }
  const batch = useBatchApproval(visible, async () => {
    cerrarVista();
    await refrescar();
  });
  const count = batch.selection.length;
  const locked = batch.busy || decidirCert.isPending || decidirSkill.isPending;

  function rejectionProps(key: string) {
    return {
      pendiente: locked,
      seleccion: count > 0,
      motivo: drafts[key],
      setMotivo(value?: string) {
        if (value === undefined) return clearDraft(key);
        if (drafts[key] === undefined) batch.discard(key);
        setDrafts(previous => ({ ...previous, [key]: value }));
      },
    };
  }

  function checkbox(key: string) {
    const item = visible.get(key);
    if (!item) return null;
    const checked = batch.marked.has(item.version);
    return (
      <label className={s.batchCheck}>
        <input type="checkbox" checked={checked} aria-label={`Seleccionar ${item.label}`}
          disabled={locked || (!checked && count >= BATCH_LIMIT)} onChange={() => batch.toggle(item)} />
        Seleccionar
      </label>
    );
  }

  async function verArchivo(c: UserCertificationItem) {
    setAbriendo(c.id);
    try {
      const archivo = await getCertificateFileUrl(c.id);
      if (archivo.type === "application/pdf") {
        // El PDF se abre en otra pestaña: la CSP no deja incrustar blobs en un iframe.
        window.open(archivo.url, "_blank", "noopener");
        setTimeout(() => URL.revokeObjectURL(archivo.url), 60_000);
      } else {
        cerrarVista();
        setVista({ certId: c.id, url: archivo.url, type: archivo.type });
      }
    } catch (e) {
      notifyError("No se pudo abrir el certificado", e instanceof Error ? e.message : undefined);
    } finally {
      setAbriendo(null);
    }
  }

  const ready = certs.isSuccess && skills.isSuccess;
  // Una respuesta perdida puede corresponder a una aprobación que ya se guardó.
  const failures = batch.result?.failures.filter(({ item }) => {
    const source = item.kind === "cert" ? certs : skills;
    return !source.isSuccess || !source.data.some(record => record.id === item.id && record.status === "approved");
  }) ?? [];
  const confirmed = batch.result ? batch.result.approved + batch.result.failures.length - failures.length : 0;

  return (
    <div className="page-stack">
      {!puedeValidar ? (
        <p className="muted-small" style={{ margin: 0 }}>
          La validación de habilidades está reservada al superadministrador.
        </p>
      ) : null}

      {!ready && (certs.error || skills.error ? (
        <div className="form-error" role="alert">
          No se pudieron cargar los pendientes de validar.{" "}
          <button type="button" className="button button-secondary button-sm"
            disabled={certs.isFetching || skills.isFetching} onClick={() => {
              if (certs.error) void certs.refetch();
              if (skills.error) void skills.refetch();
            }}>Reintentar consulta</button>
        </div>
      ) : <LoadingState>Cargando pendientes…</LoadingState>)}

      {canBatch && (
        <section className={`panel ${s.batch}`} aria-label="Aprobación en lote">
          <div className={s.toolbar}>
            <label className={s.actions}>
              Mostrar
              <select value={filter} disabled={locked || !ready} onChange={event => {
                batch.choose([]);
                setFilter(event.target.value);
              }}>
                <option value="all">Todos los pendientes</option>
                <option value="cert">Certificaciones</option>
                <option value="skill">Habilidades</option>
              </select>
            </label>
            <div className={s.actions}>
              <span role="status">{count} de {BATCH_LIMIT} seleccionados</span>
              <button type="button" className="button button-secondary button-sm"
                disabled={locked || !visible.size || count === Math.min(visible.size, BATCH_LIMIT)}
                onClick={() => batch.choose([...visible.values()])}>
                {visible.size > BATCH_LIMIT ? `Marcar los primeros ${BATCH_LIMIT}` : "Marcar visibles"}
              </button>
              <button type="button" className="button button-ghost button-sm" disabled={locked || !count}
                onClick={() => batch.choose([])}>Limpiar selección</button>
            </div>
          </div>
          {equipo.isError && <p role="alert">No se pudo cargar el equipo para la aprobación en lote.{" "}
            <button className="button button-secondary button-sm" type="button" onClick={() => void equipo.refetch()}>Reintentar</button>
          </p>}
          {batch.result && (
            <div role="status" tabIndex={-1} ref={focusSummary}>
              <strong>Aprobados · {confirmed}</strong>
              {failures.length > 0 && (
                <>
                  <span> · Sin confirmar · {failures.length}</span>
                  <ul className={s.reviewList}>
                    {failures.map(({ item, reason }) =>
                      <li key={item.version}>{item.label}. {reason}{batch.marked.has(item.version) && " Puedes reintentar."}</li>)}
                  </ul>
                </>
              )}
            </div>
          )}
          {batch.progress ? (
            <div role="status">
              Procesados {batch.progress.completed} de {batch.progress.total}
              <progress aria-label="Progreso de la aprobación" value={batch.progress.completed} max={batch.progress.total} />
            </div>
          ) : count > 0 ? (
            <div>
              <h3>Revisa tu selección</h3>
              <ol className={s.reviewList}>
                {batch.selection.map(item => <li key={item.version}>{item.label}</li>)}
              </ol>
              <button type="button" className="button button-success" disabled={locked} onClick={batch.approve}>
                {batch.result ? "Reintentar fallidos" : "Aprobar selección"} ({count})
              </button>
            </div>
          ) : !batch.result && ready && (
            <p className={s.intro}>Marca solo registros que ya revisaste. Puedes aprobar hasta {BATCH_LIMIT} por lote.</p>
          )}
        </section>
      )}

      {ready && filter !== "skill" && <article className="panel">
        <div className="panel-head">
          <div>
            <h3>Certificaciones por validar</h3>
            <p className="muted-small" style={{ margin: 0 }}>
              Abre el certificado, compáralo con el enlace del emisor y decide.
            </p>
          </div>
          <span className="badge badge-pending">{pendientesCert.length}</span>
        </div>

        {pendientesCert.length === 0 ? (
          <EmptyState icon={CheckCheck} title="No hay certificaciones pendientes" />
        ) : (
          <div className="page-stack">
            {pendientesCert.map((c) => (
              <div key={c.id} className={s.revision}>
                <Credencial cert={c} persona={personas.get(c.user_id)?.full_name ?? `Persona #${c.user_id}`}>
                  <div className={s.actions}>
                    {c.has_file ? (
                      <button
                        type="button"
                        className="button button-secondary button-sm"
                        disabled={abriendo === c.id}
                        onClick={() => verArchivo(c)}
                      >
                        <FileText size={14} aria-hidden="true" />
                        {abriendo === c.id ? "Abriendo…" : "Ver certificado"}
                      </button>
                    ) : null}
                    {c.url ? (
                      <a className="button button-ghost button-sm" href={c.url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={14} aria-hidden="true" /> Verificar en el emisor
                      </a>
                    ) : null}
                  </div>
                  {checkbox(`cert:${c.id}`)}
                  {canVerifyCert(c.user_id) ? (
                    <Decision
                      {...rejectionProps("cert:" + c.id)}
                      onAprobar={() => decidirCert.mutate({ id: c.id, status: "approved" })}
                      onRechazar={(motivo) => decidirCert.mutate({ id: c.id, status: "rejected", motivo })}
                    />
                  ) : null}
                </Credencial>
                <div className={s.preview} aria-live="polite">
                  {vista?.certId === c.id ? (
                    // eslint-disable-next-line @next/next/no-img-element -- blob local, sin optimizacion posible
                    <img src={vista.url} alt={`Certificado ${c.name}`} />
                  ) : c.has_file ? (
                    "Pulsa «Ver certificado». Las imágenes se muestran aquí; los PDF se abren en otra pestaña."
                  ) : (
                    "Sin certificado adjunto. Valida solo si el enlace del emisor lo confirma."
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </article>}

      {ready && filter !== "cert" && <article className="panel">
        <div className="panel-head">
          <div>
            <h3>Skills por validar</h3>
          </div>
          <span className="badge badge-pending">{pendientesSkill.length}</span>
        </div>
        {pendientesSkill.length === 0 ? (
          <EmptyState icon={CheckCheck} title="No hay skills pendientes" />
        ) : (
          <div className={s.skills}>
            {pendientesSkill.map((k) => (
              <div key={k.id} className={`${s.skill} ${s.reviewSkill}`}>
                <div>
                  <strong><ConMarca nombre={k.skill_name ?? `Skill #${k.skill_id}`} /></strong>
                  <p className="muted-small" style={{ margin: "2px 0 0" }}>{personas.get(k.user_id)?.full_name ?? `Persona #${k.user_id}`}</p>
                  {checkbox(`skill:${k.id}`)}
                </div>
                <Nivel valor={k.level} />
                {puedeValidar ? (
                  <Decision
                    {...rejectionProps("skill:" + k.id)}
                    onAprobar={() => decidirSkill.mutate({ id: k.id, status: "approved" })}
                    onRechazar={(motivo) => decidirSkill.mutate({ id: k.id, status: "rejected", motivo })}
                  />
                ) : <span />}
              </div>
            ))}
          </div>
        )}
      </article>}
    </div>
  );
}
