"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Modal } from "@/components/ui/modal";
import { createProjectRequirement, deleteProjectRequirement, getProjectRequirements, getSkills, type ProjectRequirementItem } from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { AvisoBloque } from "@/components/proyectos/aviso-bloque";

import { fechaDia } from "./project-info";

const EMPTY = { skillId: "", level: "", required: true };

/** Habilidades que pide el proyecto. De ellas salen las recomendaciones de personas. */
export function ProjectSkills({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = QK.projectSkills(projectId);
  const { data: items = [], isError, error, isLoading, isFetching, refetch } = useQuery({ queryKey, queryFn: () => getProjectRequirements(projectId) });
  const skills = useQuery({ queryKey: QK.skills(), queryFn: getSkills, enabled: canEdit });
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const available = (skills.data ?? []).filter((skill) => !items.some((item) => item.skill_id === skill.id));

  async function add(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await createProjectRequirement({ project_id: projectId, skill_id: Number(draft.skillId), level: draft.level.trim() || null, is_required: draft.required });
      await queryClient.invalidateQueries({ queryKey });
      setOpen(false);
      setDraft(EMPTY);
      notifySuccess("Habilidad agregada");
    } catch (err) {
      notifyError("No se pudo agregar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: ProjectRequirementItem) {
    if (!await confirmDelete({ title: `¿Quitar ${item.skill_name ?? "esta habilidad"}?`, text: "El proyecto dejará de pedirla.", confirmText: "Quitar" })) return;
    try {
      await deleteProjectRequirement(item.id);
      await queryClient.invalidateQueries({ queryKey });
      notifySuccess("Habilidad quitada");
    } catch (err) {
      notifyError("No se pudo quitar", err instanceof Error ? err.message : undefined);
    }
  }

  const row = `table-row ${canEdit ? "table-row-5" : "table-row-wide"}`;
  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Habilidades</p>
          <h3>Requerimientos del proyecto</h3>
        </div>
        {canEdit ? (
          <div className="panel-actions">
            <button className="button button-primary" type="button" onClick={() => setOpen(true)}>Agregar habilidad</button>
          </div>
        ) : null}
      </div>
      {isError ? (
        <AvisoBloque que="los requerimientos" error={error} onRetry={() => void refetch()} retrying={isFetching} />
      ) : isLoading ? (
        <p className="muted-small" role="status">Cargando habilidades…</p>
      ) : items.length === 0 ? (
        <div className="empty-state">No hay requerimientos definidos.</div>
      ) : (
        <div className="table-like">
          <div className={`${row} table-head`}>
            <span>Habilidad</span><span>Nivel</span><span>Requerido</span><span>Creado</span>{canEdit ? <span>Acciones</span> : null}
          </div>
          {items.map((item) => (
            <div className={row} key={item.id}>
              <span>{item.skill_name || `Habilidad #${item.skill_id}`}</span>
              <span>{item.level || "-"}</span>
              <span>{item.is_required ? "Sí" : "No"}</span>
              <span>{fechaDia(item.created_at)}</span>
              {canEdit ? <span><button className="button button-ghost button-sm" type="button" aria-label={`Quitar ${item.skill_name ?? "habilidad"}`} onClick={() => remove(item)}>Quitar</button></span> : null}
            </div>
          ))}
        </div>
      )}

      <Modal isOpen={open} title="Agregar habilidad" onClose={() => setOpen(false)}>
        <form className="entity-form" onSubmit={add}>
          {skills.isError ? <AvisoBloque que="la lista de habilidades" error={skills.error} onRetry={() => void skills.refetch()} retrying={skills.isFetching} />
            : skills.isSuccess && available.length === 0 ? <p className="muted-small">El proyecto ya pide todas las habilidades registradas.</p> : null}
          <select aria-label="Habilidad" value={draft.skillId} onChange={(event) => setDraft({ ...draft, skillId: event.target.value })} required>
            <option value="">Selecciona una habilidad</option>
            {available.map((skill) => <option key={skill.id} value={skill.id}>{skill.name}</option>)}
          </select>
          <input aria-label="Nivel" placeholder="Nivel (ej: Senior)" maxLength={50} value={draft.level} onChange={(event) => setDraft({ ...draft, level: event.target.value })} />
          <label className="checkbox-row">
            <input type="checkbox" checked={draft.required} onChange={(event) => setDraft({ ...draft, required: event.target.checked })} />
            Requerido
          </label>
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={saving || !draft.skillId}>{saving ? "Guardando..." : "Agregar"}</button>
            <button className="button button-ghost" type="button" onClick={() => setOpen(false)}>Cancelar</button>
          </div>
        </form>
      </Modal>
    </article>
  );
}
