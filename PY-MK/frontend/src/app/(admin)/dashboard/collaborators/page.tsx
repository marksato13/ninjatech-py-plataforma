"use client";

import type { CSSProperties } from "react";
import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Search, SearchX, SlidersHorizontal, Trash2, Users, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { ConMarca } from "@/components/ui/marca-icono";
import { CollaboratorProfileDialog } from "@/components/directorio/collaborator-profile";
import d from "@/components/directorio/directorio.module.css";
import { NOMBRE_MODO, useModo } from "@/lib/modo";


import {
  CollaboratorProfile,
  DashboardUser,
  deleteCollaborator,
  getCollaborators,
  getUserCertifications,
  getUsers,
  updateCollaborator,
  uploadCollaboratorPhoto,
  UserCertificationItem,
} from "@/lib/api";
import { Award } from "lucide-react";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { resolverUrlArchivo } from "@/lib/media";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { CollaboratorForm } from "@/components/forms/collaborator-form";
import {
  formatDashboardRoleLabel,
  getRoleBadgeClass,
} from "@/lib/role-utils";
import { Modal } from "@/components/ui/modal";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { ViewModeToggle } from "@/components/ui/view-mode-toggle";
import { useBulkSelection } from "@/lib/hooks/use-bulk-selection";

// ── Availability helpers ─────────────────────────────────────────────────────
const AVAIL_COLOR: Record<string, string> = {
  available: "var(--success)",
  busy:      "var(--danger)",
  partial:   "var(--warning)",
  off:       "var(--muted)",
};
const AVAIL_LABEL: Record<string, string> = {
  available: "Disponible",
  busy:      "Ocupado",
  partial:   "Parcial",
  off:       "No disponible",
};

function availColor(status?: string | null) {
  return AVAIL_COLOR[(status ?? "").toLowerCase()] ?? "var(--muted)";
}
function availLabel(status?: string | null) {
  return AVAIL_LABEL[(status ?? "").toLowerCase()] ?? (status || "Sin estado");
}

function parseSkills(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
}

// ── Component ────────────────────────────────────────────────────────────────
// Clave propia: aquí se guarda un objeto; QK.collaborators() guarda una lista (la usa el inicio).
const CLAVE = [...QK.collaborators(), "pagina"] as const;

export default function DashboardCollaboratorsPage() {
  const currentUser    = getStoredUser();
  const isSuperAdmin   = currentUser?.role === "super_admin";
  const isAdmin        = currentUser?.role === "admin" || isSuperAdmin;
  const isCollaborator = currentUser?.role === "collaborator";
  const queryClient  = useQueryClient();

  // Filters + view mode
  const [filterAvail,    setFilterAvail]    = useState("");
  const [filterSeniority, setFilterSeniority] = useState("");
  const [filterArea, setFilterArea] = useState("");
  const [filterSkills, setFilterSkills] = useState<string[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const skillSelect = useRef<HTMLSelectElement>(null);
  const buscador = useRef<HTMLInputElement>(null);
  const modo = useModo();
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [viewProfileId, setViewProfileId] = useState<number | null>(null);
  const [editProfile, setEditProfile] = useState<CollaboratorProfile | null>(null);
  const [editForm, setEditForm] = useState({ position_title: "", bio: "", seniority: "", availability_status: "", area: "", photo_url: "", skills_json: "" });
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Skills expand state (card id → expanded bool)
  const [expandedSkills, setExpandedSkills] = useState<Record<number, boolean>>({});

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: CLAVE,
    queryFn: async () => {
      // El listado ya trae el nombre. Las cuentas solo las lee administración.
      const [profiles, users] = await Promise.all([getCollaborators(), isAdmin ? getUsers() : []]);
      return { profiles, users };
    },
  });

  // P-02: certificaciones por colaborador
  const { data: certifications = [], status: certificationStatus } = useQuery<UserCertificationItem[]>({
    queryKey: QK.userCertificationsAll(),
    queryFn: () => getUserCertifications(),
  });
  const certsByUser = useMemo(() => {
    const m: Record<number, UserCertificationItem[]> = {};
    for (const c of certifications) {
      if (!m[c.user_id]) m[c.user_id] = [];
      m[c.user_id].push(c);
    }
    // 21-P-02: las vigentes primero. Una certificación vencida no puede
    // ocupar uno de los 3 espacios visibles y desplazar a una válida.
    for (const list of Object.values(m)) {
      list.sort((a, b) => Number(a.is_expired) - Number(b.is_expired));
    }
    return m;
  }, [certifications]);

  // El contador solo cuenta vigentes: es lo que el cliente interpreta
  // como "este equipo está certificado".
  const validCertCount = (userId: number) =>
    (certsByUser[userId] ?? []).filter((c) => !c.is_expired).length;
  const expiredCertCount = (userId: number) =>
    (certsByUser[userId] ?? []).filter((c) => c.is_expired).length;

  const profiles    = useMemo(() => data?.profiles ?? [], [data?.profiles]);
  const candidates = useMemo(() => {
    const matched = new Set(profiles.map((profile) => profile.user_id));
    return (data?.users ?? []).filter((user) => user.role_code === "collaborator" && !matched.has(user.id));
  }, [data?.users, profiles]);
  const usersById   = useMemo(() => {
    const map: Record<number, DashboardUser> = {};
    (data?.users ?? []).forEach((u) => { map[u.id] = u; });
    return map;
  }, [data?.users]);

  const seniorityOptions = useMemo(
    () => [...new Set(profiles.map((p) => p.seniority).filter(Boolean) as string[])].sort(),
    [profiles],
  );
  const areaOptions = useMemo(
    () => [...new Set(profiles.map((p) => p.area).filter(Boolean) as string[])].sort(),
    [profiles],
  );

  const skillOptions = useMemo(
    () => [...new Set(profiles.flatMap((p) => p.approved_skills ?? []))].sort((a, b) => a.localeCompare(b, "es")),
    [profiles],
  );
  const remainingSkills = skillOptions.filter((skill) => !filterSkills.includes(skill));

  const texto = busqueda.trim().toLocaleLowerCase("es");
  const filtered = useMemo(() =>
    profiles.filter((p) => {
      if (texto) {
        const user = usersById[p.user_id];
        const pajar = [user?.full_name, p.full_name, user?.email, p.position_title, p.area]
          .filter(Boolean).join(" ").toLocaleLowerCase("es");
        if (!pajar.includes(texto)) return false;
      }
      if (filterAvail    && (p.availability_status ?? "").toLowerCase() !== filterAvail) return false;
      if (filterSeniority && p.seniority !== filterSeniority) return false;
      if (filterArea && p.area !== filterArea) return false;
      return filterSkills.every((skill) => p.approved_skills?.includes(skill));
    }),
  [profiles, usersById, texto, filterAvail, filterSeniority, filterArea, filterSkills]);

  const bulk = useBulkSelection(filtered.map((p) => p.id));
  const viewedProfile = filtered.find((profile) => profile.id === viewProfileId);

  function viewProfileButton(profile: CollaboratorProfile, name: string) {
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Ver perfil completo de ${name}, ficha ${profile.id}`}
        className={viewMode === "cards" ? "button button-primary" : d.viewProfile}
        onClick={() => setViewProfileId(profile.id)}
      >
        Ver perfil
      </button>
    );
  }

  // KPIs
  const availableCount = profiles.filter((p) => (p.availability_status ?? "").toLowerCase() === "available").length;

  // Filtros de los selectores (la búsqueda va aparte: tiene su propio campo visible).
  const filtrosActivos = [filterAvail, filterSeniority, filterArea].filter(Boolean).length + filterSkills.length;
  const hayFiltros = filtrosActivos > 0 || texto.length > 0;

  function clearFilters() {
    setBusqueda("");
    setFilterAvail("");
    setFilterSeniority("");
    setFilterArea("");
    setFilterSkills([]);
    buscador.current?.focus();
  }

  // El nombre y las skills aprobadas se completan en el listado.
  function updateCachedProfile(updated: CollaboratorProfile) {
    queryClient.setQueryData<typeof data>(CLAVE, (prev) => prev && {
      ...prev,
      profiles: prev.profiles.map((profile) => profile.id === updated.id
        ? { ...updated, full_name: profile.full_name, approved_skills: profile.approved_skills }
        : profile),
    });
  }

  async function handleDelete(profileId: number) {
    const ok = await confirmDelete({ title: "¿Eliminar carnalito?", text: "Se eliminará el perfil permanentemente." });
    if (!ok) return;
    try {
      await deleteCollaborator(profileId);
      queryClient.setQueryData<typeof data>(CLAVE, (prev) =>
        prev ? { ...prev, profiles: prev.profiles.filter((p) => p.id !== profileId) } : prev
      );
      notifySuccess("Carnalito eliminado");
    } catch (err) {
      notifyError("No se pudo eliminar", err instanceof Error ? err.message : undefined);
    }
  }

  async function handleBulkDelete() {
    const ids = [...bulk.selected];
    const ok = await confirmDelete({
      title: `¿Eliminar ${ids.length} carnalito${ids.length === 1 ? "" : "s"}?`,
      text: "Se eliminarán los perfiles seleccionados permanentemente.",
    });
    if (!ok) return;
    const results = await Promise.allSettled(ids.map((id) => deleteCollaborator(id)));
    const failed = results.filter((r) => r.status === "rejected").length;
    queryClient.setQueryData<typeof data>(CLAVE, (prev) =>
      prev ? { ...prev, profiles: prev.profiles.filter((p) => !ids.includes(p.id)) } : prev
    );
    bulk.clear();
    if (failed > 0) notifyError("Algunos carnalitos no se pudieron eliminar", `${failed} de ${ids.length} fallaron`);
    else notifySuccess("Carnalitos eliminados");
  }

  function openEdit(profile: CollaboratorProfile) {
    setEditProfile(profile);
    setEditForm({
      position_title:      profile.position_title    ?? "",
      bio:                 profile.bio               ?? "",
      seniority:           profile.seniority         ?? "",
      availability_status: (profile.availability_status ?? "").toLowerCase(),
      area:                profile.area              ?? "",
      photo_url:           profile.photo_url         ?? "",
      skills_json:         parseSkills(profile.skills_json).join(", "),
    });
  }

  async function saveEdit() {
    if (!editProfile) return;
    try {
      const skillsArray = editForm.skills_json.split(",").map((s) => s.trim()).filter(Boolean);
      const updated = await updateCollaborator(editProfile.id, {
        position_title:      editForm.position_title      || null,
        bio:                 editForm.bio                 || null,
        seniority:           editForm.seniority           || null,
        availability_status: editForm.availability_status || null,
        area:                editForm.area                || null,
        photo_url:           editForm.photo_url           || null,
        skills_json:         skillsArray.length ? JSON.stringify(skillsArray) : null,
      });
      updateCachedProfile(updated);
      notifySuccess("Perfil actualizado");
      setEditProfile(null);
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    }
  }

  async function handlePhotoUpload(file: File | null) {
    if (!file || !editProfile) return;
    try {
      setUploadingPhoto(true);
      const updated = await uploadCollaboratorPhoto(editProfile.id, file);
      setEditProfile(updated);
      setEditForm((f) => ({ ...f, photo_url: updated.photo_url ?? "" }));
      updateCachedProfile(updated);
      notifySuccess("Foto subida");
    } catch (err) {
      notifyError("No se pudo subir la foto", err instanceof Error ? err.message : undefined);
    } finally {
      setUploadingPhoto(false);
    }
  }

  function deleteMenu(profile: CollaboratorProfile, name: string) {
    return (
      <DropdownMenu label={"Acciones de " + name}>
        <button type="button" className="danger-action" onClick={() => handleDelete(profile.id)}>
          <Trash2 size={16} aria-hidden="true" />Eliminar
        </button>
      </DropdownMenu>
    );
  }

  const total = profiles.length;
  const listo = !isLoading && !error;
  const vacio = listo && total === 0;
  const sinResultados = listo && total > 0 && filtered.length === 0;
  const etiquetaDisp = AVAIL_LABEL[filterAvail] ?? filterAvail;

  return (
    <section className={`page-stack ${d.directorio}`} aria-busy={isLoading || undefined}>

      {/* Cabecera: el título lleva el resumen y hay un único CTA primario. */}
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
          {isAdmin && (
            <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}>
              Nuevo carnalito
            </button>
          )}
        </div>
      </header>

      {/* Filtros: solo tienen sentido cuando hay a quién filtrar. */}
      {listo && total > 0 && (
        <div className={d.barra} role="search" aria-label="Filtrar carnalitos">
          <div className={d.fila}>
            <label className={d.busqueda}>
              <span className="solo-lectores">Buscar por nombre, correo, cargo o área</span>
              <Search size={16} aria-hidden="true" />
              <input
                ref={buscador}
                className={d.control}
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar nombre, correo o cargo"
                autoComplete="off"
              />
            </label>
            <button
              type="button"
              className={d.alternar}
              aria-expanded={filtrosAbiertos}
              aria-controls="carnalitos-selectores"
              onClick={() => setFiltrosAbiertos((v) => !v)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              Filtros{filtrosActivos > 0 ? ` (${filtrosActivos})` : ""}
            </button>
            <div id="carnalitos-selectores" className={d.selectores} data-abierto={filtrosAbiertos}>
              <select className={d.control} aria-label="Disponibilidad" value={filterAvail} onChange={(e) => setFilterAvail(e.target.value)}>
                <option value="">Disponibilidad</option>
                <option value="available">Disponible</option>
                <option value="busy">Ocupado</option>
                <option value="partial">Parcial</option>
                <option value="off">No disponible</option>
              </select>
              <select className={d.control} aria-label="Seniority" value={filterSeniority} onChange={(e) => setFilterSeniority(e.target.value)} disabled={seniorityOptions.length === 0}>
                <option value="">Seniority</option>
                {seniorityOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className={d.control} aria-label="Área" value={filterArea} onChange={(e) => setFilterArea(e.target.value)} disabled={areaOptions.length === 0}>
                <option value="">Área</option>
                {areaOptions.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <select
                id="collaborator-skill-filter"
                name="skill"
                className={d.control}
                aria-label="Añadir skill al filtro"
                ref={skillSelect}
                value=""
                disabled={remainingSkills.length === 0}
                onChange={(e) => {
                  const skill = e.target.value;
                  if (skill) setFilterSkills((current) => [...current, skill]);
                }}
              >
                <option value="">{remainingSkills.length > 0 ? "Skill" : "Sin skills aprobadas"}</option>
                {remainingSkills.map((skill) => <option key={skill} value={skill}>{skill}</option>)}
              </select>
            </div>
          </div>

          <div className={d.estado}>
            {filtrosActivos > 0 ? (
              <ul className={d.chips} aria-label="Filtros activos">
                {filterAvail && (
                  <li><button type="button" className={d.chip} aria-label={`Quitar filtro disponibilidad ${etiquetaDisp}`} onClick={() => { setFilterAvail(""); buscador.current?.focus(); }}>
                    <span>Disponibilidad</span>{etiquetaDisp}<X size={14} aria-hidden="true" />
                  </button></li>
                )}
                {filterSeniority && (
                  <li><button type="button" className={d.chip} aria-label={`Quitar filtro seniority ${filterSeniority}`} onClick={() => { setFilterSeniority(""); buscador.current?.focus(); }}>
                    <span>Seniority</span>{filterSeniority}<X size={14} aria-hidden="true" />
                  </button></li>
                )}
                {filterArea && (
                  <li><button type="button" className={d.chip} aria-label={`Quitar filtro área ${filterArea}`} onClick={() => { setFilterArea(""); buscador.current?.focus(); }}>
                    <span>Área</span>{filterArea}<X size={14} aria-hidden="true" />
                  </button></li>
                )}
                {filterSkills.map((skill) => (
                  <li key={skill}><button type="button" className={d.chip} aria-label={`Quitar skill ${skill}`} onClick={() => {
                    setFilterSkills((current) => current.filter((selected) => selected !== skill));
                    skillSelect.current?.focus();
                  }}>
                    <span>Skill</span><span translate="no" style={{ color: "inherit" }}>{skill}</span><X size={14} aria-hidden="true" />
                  </button></li>
                ))}
                <li><button type="button" className={d.limpiar} onClick={clearFilters}>Limpiar</button></li>
              </ul>
            ) : modo !== "todo" ? (
              <p className={d.nota}>El directorio muestra a todo el equipo: el modo {NOMBRE_MODO[modo]} no lo filtra.</p>
            ) : <span />}
            <p className={d.contador} aria-live="polite">
              {hayFiltros
                ? `${filtered.length} de ${total} ${total === 1 ? "carnalito" : "carnalitos"}`
                : `${total} ${total === 1 ? "carnalito" : "carnalitos"}`}
            </p>
          </div>
        </div>
      )}

      {/* Error: no se mezcla con el vacío ni con un contador en cero. */}
      {error && (
        <div className={d.aviso} data-tipo="error" role="alert">
          <span className={d.avisoIcono} aria-hidden="true"><AlertTriangle size={20} strokeWidth={1.75} /></span>
          <p className={d.avisoTitulo}>No se pudo cargar el directorio</p>
          <p className={d.avisoTexto}>
            {error instanceof Error && error.message ? `${error.message}. ` : ""}Vuelve a intentarlo; si sigue igual, avisa al equipo.
          </p>
          <button className="button button-secondary" type="button" onClick={() => void refetch()} disabled={isFetching} aria-busy={isFetching || undefined}>
            {isFetching ? "Reintentando…" : "Reintentar"}
          </button>
        </div>
      )}

      {isLoading && (
        <div className={d.rejilla} aria-hidden="true">
          <div className={d.esqueleto} /><div className={d.esqueleto} /><div className={d.esqueleto} />
        </div>
      )}
      {isLoading && <p className="solo-lectores" role="status">Cargando carnalitos…</p>}

      {/* Equipo vacío: ancho completo, sin repetir el CTA de la cabecera. */}
      {vacio && (
        <div className={`${d.aviso} ${d.entra}`} role="status">
          <span className={d.avisoIcono} aria-hidden="true"><Users size={20} strokeWidth={1.75} /></span>
          <p className={d.avisoTitulo}>Todavía no hay carnalitos</p>
          <p className={d.avisoTexto}>
            {isAdmin
              ? "Registra al primero con «Nuevo carnalito»: necesita una cuenta de usuario ya creada."
              : "Cuando un administrador registre al equipo, aparecerá aquí."}
          </p>
        </div>
      )}

      {/* Sin resultados por filtros: la salida es quitar filtros, no crear. */}
      {sinResultados && (
        <div className={d.aviso} role="status">
          <span className={d.avisoIcono} aria-hidden="true"><SearchX size={20} strokeWidth={1.75} /></span>
          <p className={d.avisoTitulo}>Ningún carnalito coincide</p>
          <p className={d.avisoTexto}>Hay {total} en el equipo, pero ninguno cumple estos filtros. Quita alguno o límpialos todos.</p>
          <button className="button button-secondary" type="button" onClick={clearFilters}>Limpiar filtros</button>
        </div>
      )}

      {/* ── CARDS VIEW ── */}
      {listo && viewMode === "cards" && filtered.length > 0 && (
        <div className={`${d.rejilla} ${d.entra}`}>
          {filtered.map((profile) => {
            const user      = usersById[profile.user_id];
            const name      = user?.full_name || profile.full_name || `Usuario #${profile.user_id}`;
            const skills    = parseSkills(profile.skills_json);
            const expanded  = expandedSkills[profile.id] ?? false;
            const visSkills = expanded ? skills : skills.slice(0, 4);
            const color     = availColor(profile.availability_status);

            return (
              <article
                className="card person-card"
                key={profile.id}
              >
                <div className="card-header">
                  <Avatar name={name} size="lg" photo={resolverUrlArchivo(profile.photo_url)} />
                  <div className="card-title">
                    <strong>{name}</strong>
                    {user && <span className="card-subtitle">{user.email || "Sin correo"}</span>}
                  </div>
                  <div className="card-badges">
                    <span className={`badge badge-role ${getRoleBadgeClass(user?.role_code || "collaborator")}`}>
                      {formatDashboardRoleLabel(user?.role_code || "collaborator")}
                    </span>
                    <span className={d.disponibilidad} style={{ "--estado": color } as CSSProperties}>
                      {availLabel(profile.availability_status)}
                    </span>
                  </div>
                </div>

                <div className="card-meta">
                  <div><span className="card-label">Cargo</span><span>{profile.position_title || "Sin cargo"}</span></div>
                  <div><span className="card-label">Seniority</span><span>{profile.seniority || "—"}</span></div>
                  {profile.area && <div><span className="card-label">Área</span><span>{profile.area}</span></div>}
                  {(certsByUser[profile.user_id]?.length ?? 0) > 0 && (
                    <div>
                      <span className="card-label">Certificaciones</span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--success)" }}>
                        <Award size={12} />
                        {validCertCount(profile.user_id)}
                        {expiredCertCount(profile.user_id) > 0 && (
                          <span style={{ color: "var(--muted)", fontWeight: 400 }}>
                            (+{expiredCertCount(profile.user_id)} vencida{expiredCertCount(profile.user_id) > 1 ? "s" : ""})
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>

                {(certsByUser[profile.user_id]?.length ?? 0) > 0 && (
                  <div className="card-tags">
                    {certsByUser[profile.user_id].slice(0, 3).map((c) => (
                      <span
                        key={c.id}
                        className="tag"
                        title={c.is_expired ? `${c.issuer || ""} — vencida el ${c.expires_at?.slice(0, 10)}` : (c.issuer || "")}
                        style={c.is_expired
                          ? { background: "rgba(148,163,184,0.12)", color: "var(--muted)", border: "1px solid rgba(148,163,184,0.25)", textDecoration: "line-through" }
                          : { background: "rgba(52,211,153,0.16)", color: "var(--success)", border: "1px solid rgba(52,211,153,0.3)" }}
                      >
                        <Award size={16} style={{ marginRight: 8 }} />
                        {c.name.length > 22 ? c.name.slice(0, 22) + "…" : c.name}
                        {c.is_expired && " · vencida"}
                      </span>
                    ))}
                    {certsByUser[profile.user_id].length > 3 && (
                      <span className="tag" style={{ color: "var(--muted)" }}>
                        +{certsByUser[profile.user_id].length - 3} más
                      </span>
                    )}
                  </div>
                )}

                {skills.length > 0 && (
                  <div className="card-tags">
                    {visSkills.map((sk) => <span className="tag max-w-full whitespace-normal" key={sk}><ConMarca nombre={sk} size={13} /></span>)}
                    {skills.length > 4 && (
                      <button
                        type="button"
                        className="tag"
                        style={{ cursor: "pointer", background: "var(--primary-soft)", color: "var(--text)", border: "1px solid var(--line-active)" }}
                        aria-expanded={expanded}
                        onClick={() => setExpandedSkills((prev) => ({ ...prev, [profile.id]: !expanded }))}
                      >
                        {expanded ? "Ver menos" : `+${skills.length - 4} más`}
                      </button>
                    )}
                  </div>
                )}

                <div className="card-actions">
                  {viewProfileButton(profile, name)}
                  {(isAdmin || (isCollaborator && profile.user_id === currentUser?.id)) && (
                    <button className="button button-secondary" type="button" onClick={() => openEdit(profile)}>
                      Editar
                    </button>
                  )}
                  {isSuperAdmin && deleteMenu(profile, name)}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ── TABLE VIEW ── */}
      {listo && viewMode === "table" && filtered.length > 0 && (
        <article className="panel">
          {isSuperAdmin && (
            <BulkActionBar
              count={bulk.count}
              itemLabel="carnalito"
              onClear={bulk.clear}
              actions={[{ label: "Eliminar", variant: "danger", icon: <Trash2 size={14} />, onClick: handleBulkDelete }]}
            />
          )}
          <div className="table-like">
            <div className="table-row table-head !grid-cols-[24px_32px_minmax(0,1fr)_140px_100px_120px_100px_170px] max-[1100px]:!hidden">
              {isSuperAdmin ? (
                <input type="checkbox" checked={bulk.allSelected} onChange={bulk.toggleAll} aria-label="Seleccionar todos los carnalitos" />
              ) : <span />}
              <span></span>
              <span>Carnalito</span>
              <span>Cargo</span>
              <span>Seniority</span>
              <span>Skills</span>
              <span>Disponib.</span>
              <span>Acciones</span>
            </div>
            {filtered.map((profile) => {
              const user   = usersById[profile.user_id];
              const name   = user?.full_name || profile.full_name || `Usuario #${profile.user_id}`;
              const skills = parseSkills(profile.skills_json);
              const color  = availColor(profile.availability_status);
              return (
                <div className="table-row items-center [overflow-wrap:anywhere] !grid-cols-[24px_32px_minmax(0,1fr)_140px_100px_120px_100px_170px] max-[1100px]:!grid-cols-[24px_32px_minmax(0,1fr)] max-[1100px]:[&>:nth-child(n+4)]:!col-start-3" key={profile.id}>
                  {isSuperAdmin ? (
                    <input type="checkbox" checked={bulk.isSelected(profile.id)} onChange={() => bulk.toggle(profile.id)} aria-label={`Seleccionar ${name}`} />
                  ) : <span />}
                  <Avatar name={name} size="sm" photo={resolverUrlArchivo(profile.photo_url)} />
                  <span>
                    <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{name}</div>
                    <div style={{ color: "var(--muted)", fontSize: "0.73rem" }}>{user?.email}</div>
                    {viewProfileButton(profile, name)}
                  </span>
                  <span style={{ fontSize: "0.82rem" }}>{profile.position_title || "—"}</span>
                  <span className="muted-small">{profile.seniority || "—"}</span>
                  <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {skills.slice(0, 2).map((sk) => <span className="tag max-w-full whitespace-normal" key={sk} style={{ fontSize: "0.68rem" }}><ConMarca nombre={sk} size={11} /></span>)}
                    {skills.length > 2 && <span style={{ fontSize: "0.68rem", color: "var(--muted)" }}>+{skills.length - 2}</span>}
                  </span>
                  <span style={{ fontWeight: 600, fontSize: "0.75rem", color }}>{availLabel(profile.availability_status)}</span>
                  <span className="panel-actions">
                    {(isAdmin || (isCollaborator && profile.user_id === currentUser?.id)) && (
                      <button className="button button-secondary button-sm" type="button" onClick={() => openEdit(profile)}>Editar</button>
                    )}
                    {isSuperAdmin && deleteMenu(profile, name)}
                  </span>
                </div>
              );
            })}
          </div>
        </article>
      )}

      {listo && viewedProfile && (
        <CollaboratorProfileDialog
          profile={viewedProfile}
          name={usersById[viewedProfile.user_id]?.full_name || viewedProfile.full_name || `Usuario #${viewedProfile.user_id}`}
          availability={availLabel(viewedProfile.availability_status)}
          skills={parseSkills(viewedProfile.skills_json)}
          certificates={certsByUser[viewedProfile.user_id] ?? []}
          certificationStatus={certificationStatus}
          onClose={() => setViewProfileId(null)}
        />
      )}

      {/* ── CREATE MODAL ── */}
      <Modal isOpen={createOpen} title="Crear ficha de carnalito" onClose={() => setCreateOpen(false)}>
        <CollaboratorForm
          candidates={candidates}
          onCreated={(profile) => {
            queryClient.setQueryData<typeof data>(CLAVE, (prev) =>
              prev ? { ...prev, profiles: [...prev.profiles.filter((row) => row.user_id !== profile.user_id), profile] } : prev
            );
            void queryClient.invalidateQueries({ queryKey: CLAVE, exact: true });
            setCreateOpen(false);
          }}
        />
      </Modal>

      {/* ── EDIT MODAL ── */}
      <Modal isOpen={!!editProfile} title={`Editar — ${usersById[editProfile?.user_id ?? 0]?.full_name ?? editProfile?.full_name ?? "Carnalito"}`} onClose={() => setEditProfile(null)}>
        <div className="entity-form">
          <label className="form-field">
            Cargo / posición
            <input value={editForm.position_title} onChange={(e) => setEditForm((f) => ({ ...f, position_title: e.target.value }))} />
          </label>
          <label className="form-field">
            Disponibilidad
            <select value={editForm.availability_status} onChange={(e) => setEditForm((f) => ({ ...f, availability_status: e.target.value }))}>
              <option value="">Disponibilidad</option>
              <option value="available">Disponible</option>
              <option value="busy">Ocupado</option>
              <option value="partial">Parcial</option>
              <option value="off">No disponible</option>
          </select>
          </label>
          <label className="form-field">
            Seniority
            <select value={editForm.seniority} onChange={(e) => setEditForm((f) => ({ ...f, seniority: e.target.value }))}>
              <option value="">Seniority</option>
              {["Junior", "Mid", "Senior", "Lead", "Principal"].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          </label>
          <label className="form-field">
            Área
            <select value={editForm.area} onChange={(e) => setEditForm((f) => ({ ...f, area: e.target.value }))}>
              <option value="">Área — sin asignar</option>
              <option value="Operaciones">Operaciones</option>
              <option value="Comercial">Comercial</option>
              <option value="Administración">Administración</option>
              <option value="Tecnología">Tecnología</option>
              <option value="Seguridad">Seguridad</option>
          </select>
          </label>
          <div className="stack-row">
            {editProfile && <Avatar name={usersById[editProfile.user_id]?.full_name || editProfile.full_name || "Carnalito"} size="xxl" photo={resolverUrlArchivo(editForm.photo_url)} />}
            <label className="form-field">
              Foto de perfil
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handlePhotoUpload(e.target.files?.[0] ?? null)}
                disabled={uploadingPhoto}
              />
            </label>
            {uploadingPhoto && <span className="muted-small">Subiendo...</span>}
          </div>
          <label className="form-field">
            URL de foto
            <input value={editForm.photo_url} onChange={(e) => setEditForm((f) => ({ ...f, photo_url: e.target.value }))} placeholder="URL de foto (https://...)" />
          </label>
          <label className="form-field">
            Skills
            <input value={editForm.skills_json} onChange={(e) => setEditForm((f) => ({ ...f, skills_json: e.target.value }))} placeholder="Skills (separadas por coma: Python, AWS, Cisco)" />
          </label>
          <label className="form-field">
            Bio / descripción profesional
            <textarea value={editForm.bio} onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))} rows={3} />
          </label>
          <div className="form-actions">
            <button className="button button-secondary" type="button" onClick={() => setEditProfile(null)}>Cancelar</button>
            <button className="button button-primary" type="button" onClick={saveEdit}>Guardar cambios</button>
          </div>
        </div>
      </Modal>

    </section>
  );
}
