"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";

import { createSkill, createUserSkill, getSkills, getUserSkills, updateUserSkill, type UserSkillItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/query-state";
import { ConMarca } from "@/components/ui/marca-icono";

import s from "./formacion.module.css";

const LEVELS = [
  { value: "1", label: "1 · Lo conozco" },
  { value: "2", label: "2 · Lo uso con ayuda" },
  { value: "3", label: "3 · Lo uso solo" },
  { value: "4", label: "4 · Lo enseño" },
  { value: "5", label: "5 · Referente" },
] as const;
const findLevel = (value?: string | null) => LEVELS.find(level => level.value === value);
const ESTADO: Record<string, { texto: string; clase: string }> = {
  pending: { texto: "En validación", clase: "badge-pending" },
  approved: { texto: "Validada", clase: "badge-active" },
  rejected: { texto: "Rechazada", clase: "badge-rejected" },
};

export function Nivel({ valor }: { valor: string | null | undefined }) {
  const level = findLevel(valor);
  if (!level) return <span className="muted-small">{valor || "—"}</span>;
  const n = Number(level.value);
  return (
    <span className={s.nivel} role="img" aria-label={`Nivel ${n} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} data-on={i <= n} />)}
    </span>
  );
}

function LevelOptions() {
  return LEVELS.map(level => <option key={level.value} value={level.value}>{level.label}</option>);
}

function SkillRow({ item, canWrite, saving, onSave }: {
  item: UserSkillItem;
  canWrite: boolean;
  saving: boolean;
  onSave: (level: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const current = findLevel(item.level);
  const name = item.skill_name ?? `Habilidad #${item.skill_id}`;
  const state = ESTADO[item.status] ?? { texto: item.status, clase: "badge-pending" };
  const changed = findLevel(draft) && draft !== current?.value;
  return (
    <div className={s.skill} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))" }}>
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        <div className={s.actions}>
          <strong><ConMarca nombre={name} size={18} /></strong>
          <span className={`badge ${state.clase}`}>{state.texto}</span>
        </div>
        <p className="muted-small" style={{ margin: "6px 0 0" }}>
          {current ? `Nivel ${current.label}` : item.level ? `Nivel anterior · ${item.level}` : "Sin nivel registrado"}
        </p>
        {item.status === "rejected" && item.rejection_reason && (
          <p className="muted-small" style={{ margin: "4px 0 0" }}>Motivo del rechazo · {item.rejection_reason}</p>
        )}
      </div>
      {canWrite && (
        <div className={s.actions}>
          <select style={{ maxWidth: "100%" }} aria-label={`Nivel en ${name}`} value={draft || current?.value || ""}
            disabled={saving} onChange={event => setDraft(event.target.value)}>
            {!current && <option value="">Elegir nivel del 1 al 5</option>}
            <LevelOptions />
          </select>
          {changed && (
            <>
              {item.status === "approved" && (
                <p role="status" className="muted-small" style={{ margin: 0 }}>
                  Al guardar el cambio, la habilidad volverá a validación.
                </p>
              )}
              <button type="button" className="button button-primary" disabled={saving} onClick={() => onSave(draft)}>
                Guardar nivel
              </button>
              <button type="button" className="button button-ghost" disabled={saving} onClick={() => setDraft("")}>
                Cancelar
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function MisSkills({ userId, canWrite }: { userId: number; canWrite: boolean }) {
  const qc = useQueryClient();
  const [skillId, setSkillId] = useState("");
  const [nueva, setNueva] = useState("");
  const [nivel, setNivel] = useState("");

  const catalogo = useQuery({ queryKey: QK.skills(), queryFn: getSkills, enabled: canWrite, retry: false });
  const declaradas = useQuery({
    queryKey: [...QK.userSkills(), "mine", userId], queryFn: getUserSkills, retry: false,
  });
  const mias = declaradas.isSuccess && !declaradas.isPlaceholderData
    ? declaradas.data.filter((u) => u.user_id === userId) : [];
  const yaTengo = new Set(mias.map((m) => m.skill_id));
  const options = catalogo.isSuccess && !catalogo.isPlaceholderData
    ? catalogo.data.filter(k => k.is_active && !yaTengo.has(k.id)) : [];

  const refrescar = () => Promise.all([
    qc.invalidateQueries({ queryKey: QK.userSkills() }),
    qc.invalidateQueries({ queryKey: QK.teamMatrix() }),
    qc.invalidateQueries({ queryKey: QK.pendingApprovals() }),
  ]);

  const declarar = useMutation({
    mutationFn: async () => {
      let id = Number(skillId);
      if (skillId === "nueva") {
        const creada = await createSkill({ name: nueva.trim() });
        qc.invalidateQueries({ queryKey: QK.skills() });
        id = creada.id;
      }
      return createUserSkill({ skill_id: id, level: nivel });
    },
    onSuccess: async () => {
      await refrescar();
      setSkillId("");
      setNueva("");
      setNivel("");
      notifySuccess("Habilidad declarada", "Queda en validación.");
    },
    onError: (e) => notifyError("No se pudo declarar", e instanceof Error ? e.message : undefined),
  });

  const cambiarNivel = useMutation({
    mutationFn: (v: { id: number; level: string }) => updateUserSkill(v.id, { level: v.level }),
    onSuccess: async () => {
      await refrescar();
      notifySuccess("Nivel actualizado");
    },
    onError: (e) => notifyError("No se pudo cambiar el nivel", e instanceof Error ? e.message : undefined),
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!canWrite || !catalogo.isSuccess || !declaradas.isSuccess || declarar.isPending) return;
    if (skillId === "nueva" ? nueva.trim().length < 2 : !options.some(item => String(item.id) === skillId)) {
      notifyError("Elige una habilidad", "Selecciona una del catálogo o escribe una nueva.");
      return;
    }
    if (!findLevel(nivel)) {
      notifyError("Elige un nivel del 1 al 5");
      return;
    }
    declarar.mutate();
  };

  if (declaradas.isError) return (
    <ErrorState onRetry={() => void declaradas.refetch()} retrying={declaradas.isFetching}>No se pudieron cargar tus habilidades.</ErrorState>
  );
  if (!declaradas.isSuccess || declaradas.isPlaceholderData) return <p role="status">Cargando habilidades…</p>;

  return (
    <div className="page-stack">
      {!canWrite ? <p className={s.intro}>Solo lectura. Puedes consultar tus habilidades y sus niveles.</p> :
        catalogo.isError ? (
          <ErrorState onRetry={() => void catalogo.refetch()} retrying={catalogo.isFetching}>
            No se pudo cargar el catálogo de habilidades.
          </ErrorState>
        ) : !catalogo.isSuccess || catalogo.isPlaceholderData ? <p role="status">Cargando catálogo…</p> : <article className="panel">
        <p className={s.intro} style={{ marginBottom: 14 }}>
          Elige una habilidad y el nivel que mejor describe tu experiencia. Una vez validada, contará para asignarte a proyectos.
        </p>
        <form className={s.form} onSubmit={enviar}>
          <label>
            Habilidad
            <select value={skillId} onChange={(e) => setSkillId(e.target.value)}>
              <option value="">Elige una</option>
              {options
                .map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              <option value="nueva">Otra, que no está en la lista…</option>
            </select>
          </label>
          {skillId === "nueva" ? (
            <label>
              Nombre de la habilidad
              <input maxLength={120} value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="FortiGate SD-WAN" />
            </label>
          ) : null}
          <label>
            Nivel de dominio
            <select value={nivel} onChange={(e) => setNivel(e.target.value)}>
              <option value="">Elige un nivel del 1 al 5</option>
              <LevelOptions />
            </select>
          </label>
          <div className={s.formActions}>
            <button type="submit" className="button button-primary" disabled={declarar.isPending}>
              {declarar.isPending ? "Guardando…" : "Declarar habilidad"}
            </button>
          </div>
        </form>
      </article>}

      {mias.length === 0 ? (
        <EmptyState icon={Sparkles} title="Aún no declaras habilidades"
          description={canWrite ? "Empieza por la herramienta que más usas en los proyectos." : undefined} />
      ) : null}

      {mias.length > 0 ? (
        <div className={s.skills}>
          {mias.map(item => (
            <SkillRow key={`${item.id}-${item.level}-${item.status}`} item={item} canWrite={canWrite} saving={cambiarNivel.isPending}
              onSave={level => {
                if (canWrite && findLevel(level) && level !== item.level && !cambiarNivel.isPending) {
                  cambiarNivel.mutate({ id: item.id, level });
                }
              }} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
