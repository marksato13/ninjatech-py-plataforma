"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Users } from "lucide-react";

import { Modal } from "@/components/ui/modal";
import { createProjectMember, type DashboardUser, getUsers, type ProjectItem, type ProjectMemberItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";

import { EquipoProyecto } from "./equipo-proyecto";
import { availableUsers, memberLabel, refreshProjectTeam, TeamReadNotice } from "./project-team";

const ASSIGNMENT_LABEL: Record<string, string> = { manual: "Manual", suggested: "Sugerida", auto: "Automática" };
const EMPTY = { userId: "", role: "", allocation: "", required: false, publishing: false };

export function ProjectMembers({ project, teamQuery, canManageTeam }: {
  project: ProjectItem; teamQuery: UseQueryResult<ProjectMemberItem[]>; canManageTeam: boolean;
}) {
  const queryClient = useQueryClient();
  const [equipoAbierto, setEquipoAbierto] = useState(false);
  const [memberOpen, setMemberOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [savingMember, setSavingMember] = useState(false);
  const members = teamQuery.isSuccess ? teamQuery.data : [];

  const peopleQuery = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
    enabled: canManageTeam && memberOpen && teamQuery.isSuccess,
  });

  const collaboratorOptions = canManageTeam && memberOpen && teamQuery.isSuccess && peopleQuery.isSuccess
    ? availableUsers(peopleQuery.data, members) : [];
  const canAssign = !savingMember && collaboratorOptions.some((person) => String(person.id) === draft.userId);

  async function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAssign) return;
    const parsedUserId = Number(draft.userId);
    setSavingMember(true);
    try {
      await createProjectMember({
        project_id: project.id,
        user_id: parsedUserId,
        role_in_project: draft.role || null,
        allocation_percentage: draft.allocation ? Number(draft.allocation) : null,
        can_publish_docs: draft.publishing,
        assignment_type: "manual",
        is_required: draft.required,
      });
      await refreshProjectTeam(queryClient, project.id);
      setMemberOpen(false);
      setDraft(EMPTY);
      notifySuccess("Miembro asignado");
    } catch (err) {
      notifyError("No se pudo asignar", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingMember(false);
    }
  }

  return (
    <>
      <article className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Equipo</p>
            <h3>Miembros asignados</h3>
          </div>
          {canManageTeam && teamQuery.isSuccess && <div className="panel-actions">
            <button className="button button-ghost" type="button" onClick={() => setEquipoAbierto(true)}>
              <Users size={16} aria-hidden="true" /> Gestionar equipo
            </button>
            <button className="button button-primary" type="button" onClick={() => setMemberOpen(true)}>
              Asignar miembro
            </button>
          </div>}
        </div>
        {!teamQuery.isSuccess ? (
          <TeamReadNotice query={teamQuery} />
        ) : members.length === 0 ? (
          <div className="empty-state">No hay miembros asignados.</div>
        ) : (
          <div className="table-like">
            <div className="table-row table-head table-row-wide">
              <span>Nombre</span>
              <span>Rol</span>
              <span>Asignación</span>
              <span>Tipo</span>
            </div>
            {members.map((member) => (
              <div className="table-row table-row-wide" key={member.id}>
                <span>{memberLabel(member)}</span>
                <span>{member.role_in_project || "Carnalito"}</span>
                <span>{member.allocation_percentage ? `${member.allocation_percentage}%` : "-"}</span>
                <span>{ASSIGNMENT_LABEL[member.assignment_type] ?? member.assignment_type}</span>
              </div>
            ))}
          </div>
        )}
      </article>
      <Modal isOpen={canManageTeam && equipoAbierto} title={`Equipo de ${project.name}`} onClose={() => setEquipoAbierto(false)}>
        <EquipoProyecto proyectoId={project.id} canManageTeam={canManageTeam} />
      </Modal>
      <Modal isOpen={canManageTeam && memberOpen} title="Asignar miembro" onClose={() => setMemberOpen(false)}>
        {!teamQuery.isSuccess ? <TeamReadNotice query={teamQuery} />
          : !peopleQuery.isSuccess ? <TeamReadNotice query={peopleQuery} resource="las personas" />
          : !collaboratorOptions.length ? <p className="muted-small">No hay más personas disponibles para asignar.</p>
          : <form className="entity-form" onSubmit={handleAddMember}>
          <select aria-label="Carnalito" value={draft.userId} onChange={(event) => setDraft({ ...draft, userId: event.target.value })} required>
            <option value="">Selecciona un carnalito</option>
            {collaboratorOptions.map((user) => (
              <option key={user.id} value={user.id}>
                {user.full_name}
              </option>
            ))}
          </select>
          <input aria-label="Rol en el proyecto" placeholder="Rol en el proyecto" value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value })} />
          <input
            type="number" min={0} max={100} aria-label="Asignación (%)"
            placeholder="Asignación (%)"
            value={draft.allocation}
            onChange={(event) => setDraft({ ...draft, allocation: event.target.value })}
          />
          <label className="checkbox-row">
            <input type="checkbox" checked={draft.required} onChange={(event) => setDraft({ ...draft, required: event.target.checked })} />
            Requerido
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={draft.publishing} onChange={(event) => setDraft({ ...draft, publishing: event.target.checked })} />
            Puede publicar documentos
          </label>
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={!canAssign}>
              {savingMember ? "Guardando..." : "Asignar"}
            </button>
            <button className="button button-ghost" type="button" onClick={() => setMemberOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>}
      </Modal>
    </>
  );
}
