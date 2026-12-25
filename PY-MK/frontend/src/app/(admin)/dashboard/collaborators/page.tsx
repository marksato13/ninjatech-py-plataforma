"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, SearchX, Users } from "lucide-react";

import type { AccionesDirectorio } from "@/components/directorio/acciones";
import { CollaboratorProfileDialog } from "@/components/directorio/collaborator-profile";
import d from "@/components/directorio/directorio.module.css";
import { EditarFicha } from "@/components/directorio/editar-ficha";
import { availLabel, parseSkills, type PersonaDirectorio } from "@/components/directorio/ficha";
import { FiltrosDirectorio } from "@/components/directorio/filtros";
import { TablaDirectorio } from "@/components/directorio/tabla";
import { TarjetaPersona } from "@/components/directorio/tarjeta";
import { useFiltros } from "@/components/directorio/use-filtros";
import { CollaboratorForm } from "@/components/forms/collaborator-form";
import { Modal } from "@/components/ui/modal";
import { ViewModeToggle } from "@/components/ui/view-mode-toggle";
import {
  type CollaboratorProfile,
  type DashboardUser,
  deleteCollaborator,
  getCollaborators,
  getUserCertifications,
  getUsers,
  type UserCertificationItem,
} from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { useBulkSelection } from "@/lib/hooks/use-bulk-selection";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";

// Clave propia: aquí se guarda un objeto; QK.collaborators() guarda una lista (la usa el inicio).
const CLAVE = [...QK.collaborators(), "pagina"] as const;
type Directorio = { profiles: CollaboratorProfile[]; users: DashboardUser[] };

export default function DashboardCollaboratorsPage() {
  const currentUser = getStoredUser();
  const queryClient = useQueryClient();
  const { nivelDeRuta } = useMiAcceso();
  const isAdmin = currentUser?.role === "admin" || currentUser?.role === "super_admin";
  const canWrite = nivelDeRuta("/dashboard/collaborators") === "write";
  const canManage = isAdmin && canWrite;

  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [createOpen, setCreateOpen] = useState(false);
  const [viewId, setViewId] = useState<number | null>(null);
  const [editId, setEditId] = useState<number | null>(null);

  const { data, isLoading, error, refetch, isFetching } = useQuery<Directorio>({
    queryKey: CLAVE,
    queryFn: async () => {
      // El listado ya trae el nombre. Las cuentas solo las lee administración.
      const [profiles, users] = await Promise.all([getCollaborators(), isAdmin ? getUsers() : []]);
      return { profiles, users };
    },
  });
  const { data: certifications = [], status: certificationStatus } = useQuery<UserCertificationItem[]>({
    queryKey: QK.userCertificationsAll(),
    queryFn: () => getUserCertifications(),
  });

  const certsByUser = useMemo(() => {
    const map: Record<number, UserCertificationItem[]> = {};
    for (const cert of certifications) (map[cert.user_id] ??= []).push(cert);
    // 21-P-02: las vigentes primero. Una vencida no puede ocupar uno de los
    // 3 espacios visibles y desplazar a una válida.
    for (const list of Object.values(map)) list.sort((a, b) => Number(a.is_expired) - Number(b.is_expired));
    return map;
  }, [certifications]);

  const profiles = useMemo(() => data?.profiles ?? [], [data?.profiles]);
  const usersById = useMemo(
    () => Object.fromEntries((data?.users ?? []).map((user) => [user.id, user])) as Record<number, DashboardUser>,
    [data?.users],
  );
  const candidates = useMemo(() => {
    const matched = new Set(profiles.map((profile) => profile.user_id));
    return (data?.users ?? []).filter((user) => user.role_code === "collaborator" && !matched.has(user.id));
  }, [data?.users, profiles]);

  const filtros = useFiltros(profiles, usersById);
  const { filtered } = filtros;
  const bulk = useBulkSelection(filtered.map((p) => p.id));

  function persona(profile: CollaboratorProfile): PersonaDirectorio {
    const user = usersById[profile.user_id];
    return {
      profile,
      user,
      name: user?.full_name || profile.full_name || `Usuario #${profile.user_id}`,
      skills: parseSkills(profile.skills_json),
      certificates: certsByUser[profile.user_id] ?? [],
      canEdit: canManage || (canWrite && currentUser?.role === "collaborator" && profile.user_id === currentUser.id),
    };
  }

  function editProfiles(change: (profiles: CollaboratorProfile[]) => CollaboratorProfile[]) {
    queryClient.setQueryData<Directorio>(CLAVE, (prev) => prev && { ...prev, profiles: change(prev.profiles) });
    void queryClient.invalidateQueries({ queryKey: QK.collaborators() });
  }

  // El nombre y las skills aprobadas solo vienen en el listado.
  function saved(updated: CollaboratorProfile) {
    editProfiles((rows) => rows.map((row) => row.id === updated.id
      ? { ...updated, full_name: row.full_name, approved_skills: row.approved_skills } : row));
  }

  async function remove(ids: number[]) {
    const varios = ids.length > 1;
    if (!await confirmDelete({
      title: varios ? `¿Eliminar ${ids.length} carnalitos?` : "¿Eliminar carnalito?",
      text: varios ? "Se eliminarán los perfiles seleccionados permanentemente." : "Se eliminará el perfil permanentemente.",
    })) return;
    const results = await Promise.allSettled(ids.map((id) => deleteCollaborator(id)));
    // Solo salen de la lista los que el servidor eliminó de verdad.
    const deleted = new Set(ids.filter((_, i) => results[i].status === "fulfilled"));
    editProfiles((rows) => rows.filter((row) => !deleted.has(row.id)));
    bulk.clear();
    const failed = results.find((result) => result.status === "rejected");
    if (!failed) notifySuccess(varios ? "Carnalitos eliminados" : "Carnalito eliminado");
    else if (varios) notifyError("Algunos carnalitos no se pudieron eliminar", `${ids.length - deleted.size} de ${ids.length} fallaron`);
    else notifyError("No se pudo eliminar", failed.reason instanceof Error ? failed.reason.message : undefined);
  }

  const acciones: AccionesDirectorio = {
    canDelete: currentUser?.role === "super_admin",
    onView: setViewId,
    onEdit: setEditId,
    onDelete: (id) => void remove([id]),
  };

  const total = profiles.length;
  const listo = !isLoading && !error;
  const availableCount = profiles.filter((p) => (p.availability_status ?? "").toLowerCase() === "available").length;
  const viewedProfile = filtered.find((profile) => profile.id === viewId);
  const viewed = viewedProfile && persona(viewedProfile);
  const editedProfile = profiles.find((profile) => profile.id === editId);
  const edited = editedProfile && persona(editedProfile);

  return (
    <section className={`page-stack ${d.directorio}`} aria-busy={isLoading || undefined}>
      <header className={`${d.cabecera} ${d.entra}`}>
        <div>
          <h2 className={d.titulo}>Carnalitos</h2>
          {listo && total > 0 ? (
            <p className={d.resumen}>
              <span><strong>{total}</strong> en el equipo</span>
              <span><span className={d.punto} aria-hidden="true" /><strong>{availableCount}</strong> disponible{availableCount !== 1 ? "s" : ""}</span>
            </p>
          ) : (
            <p className={d.resumen}>Directorio del equipo de Ninja Tech</p>
          )}
        </div>
        <div className={d.acciones}>
          {total > 0 && <ViewModeToggle mode={viewMode} onChange={setViewMode} />}
          {canManage && (
            <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>Nuevo carnalito</button>
          )}
        </div>
      </header>

      {listo && total > 0 && <FiltrosDirectorio filtros={filtros} total={total} />}

      {/* Error: no se mezcla con el vacío ni con un contador en cero. */}
      {error && (
        <div className={d.aviso} data-tipo="error" role="alert">
          <span className={d.avisoIcono} aria-hidden="true"><AlertTriangle size={20} strokeWidth={1.75} /></span>
          <p className={d.avisoTitulo}>No se pudo cargar el directorio</p>
          <p className={d.avisoTexto}>{error.message ? `${error.message}. ` : ""}Vuelve a intentarlo; si sigue igual, avisa al equipo.</p>
          <button className="button button-secondary" type="button" onClick={() => void refetch()} disabled={isFetching} aria-busy={isFetching || undefined}>
            {isFetching ? "Reintentando…" : "Reintentar"}
          </button>
        </div>
      )}

      {isLoading && (
        <>
          <div className={d.rejilla} aria-hidden="true">
            <div className={d.esqueleto} /><div className={d.esqueleto} /><div className={d.esqueleto} />
          </div>
          <p className="solo-lectores" role="status">Cargando carnalitos…</p>
        </>
      )}

      {listo && total === 0 && (
        <div className={`${d.aviso} ${d.entra}`} role="status">
          <span className={d.avisoIcono} aria-hidden="true"><Users size={20} strokeWidth={1.75} /></span>
          <p className={d.avisoTitulo}>Todavía no hay carnalitos</p>
          <p className={d.avisoTexto}>
            {canManage
              ? "Registra al primero con «Nuevo carnalito»: necesita una cuenta de usuario ya creada."
              : "Cuando un administrador registre al equipo, aparecerá aquí."}
          </p>
        </div>
      )}

      {/* Sin resultados por filtros: la salida es quitar filtros, no crear. */}
      {listo && total > 0 && filtered.length === 0 && (
        <div className={d.aviso} role="status">
          <span className={d.avisoIcono} aria-hidden="true"><SearchX size={20} strokeWidth={1.75} /></span>
          <p className={d.avisoTitulo}>Ningún carnalito coincide</p>
          <p className={d.avisoTexto}>Hay {total} en el equipo, pero ninguno cumple estos filtros. Quita alguno o límpialos todos.</p>
          <button className="button button-secondary" type="button" onClick={filtros.limpiar}>Limpiar filtros</button>
        </div>
      )}

      {listo && filtered.length > 0 && (viewMode === "cards" ? (
        <div className={`${d.rejilla} ${d.entra}`}>
          {filtered.map((profile) => <TarjetaPersona key={profile.id} persona={persona(profile)} acciones={acciones} />)}
        </div>
      ) : (
        <TablaDirectorio personas={filtered.map(persona)} acciones={acciones} bulk={bulk} onBulkDelete={() => void remove([...bulk.selected])} />
      ))}

      {listo && viewed && (
        <CollaboratorProfileDialog
          profile={viewed.profile}
          name={viewed.name}
          availability={availLabel(viewed.profile.availability_status)}
          skills={viewed.skills}
          certificates={viewed.certificates}
          certificationStatus={certificationStatus}
          onClose={() => setViewId(null)}
        />
      )}

      <Modal isOpen={createOpen} title="Crear ficha de carnalito" onClose={() => setCreateOpen(false)}>
        <CollaboratorForm
          candidates={candidates}
          onCreated={(profile) => {
            editProfiles((rows) => [...rows.filter((row) => row.user_id !== profile.user_id), profile]);
            setCreateOpen(false);
          }}
        />
      </Modal>

      <Modal isOpen={!!edited} title={`Editar a ${edited?.name ?? ""}`} onClose={() => setEditId(null)}>
        {edited && <EditarFicha key={edited.profile.id} profile={edited.profile} name={edited.name} onSaved={saved} onClose={() => setEditId(null)} />}
      </Modal>
    </section>
  );
}
