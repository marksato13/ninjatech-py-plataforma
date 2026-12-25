import { type FormEvent, useState } from "react";

import { type CollaboratorProfile, updateCollaborator, uploadCollaboratorPhoto } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";

import { AREAS, availLabel, conActual, DISPONIBILIDADES, parseSkills, SENIORITIES } from "./ficha";
import { FotoFicha } from "./foto-ficha";

export function EditarFicha({ profile, name, onSaved, onClose }: {
  profile: CollaboratorProfile; name: string; onSaved: (updated: CollaboratorProfile) => void; onClose: () => void;
}) {
  const [form, setForm] = useState(() => ({
    position_title: profile.position_title ?? "",
    bio: profile.bio ?? "",
    seniority: profile.seniority ?? "",
    availability_status: (profile.availability_status ?? "").toLowerCase(),
    area: profile.area ?? "",
    photo_url: profile.photo_url ?? "",
    skills: parseSkills(profile.skills_json).join(", "),
  }));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const change = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const skills = form.skills.split(",").map((s) => s.trim()).filter(Boolean);
      onSaved(await updateCollaborator(profile.id, {
        position_title: form.position_title.trim() || null,
        bio: form.bio.trim() || null,
        seniority: form.seniority || null,
        availability_status: form.availability_status || null,
        area: form.area || null,
        photo_url: form.photo_url.trim() || null,
        skills_json: skills.length ? JSON.stringify(skills) : null,
      }));
      notifySuccess("Perfil actualizado");
      onClose();
    } catch (err) {
      notifyError("No se pudo actualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  // La foto se guarda al elegirla, sin esperar a «Guardar cambios».
  async function upload(file?: File) {
    if (!file) return;
    setUploading(true);
    try {
      const updated = await uploadCollaboratorPhoto(profile.id, file);
      change({ photo_url: updated.photo_url ?? "" });
      onSaved(updated);
      notifySuccess("Foto subida");
    } catch (err) {
      notifyError("No se pudo subir la foto", err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  }

  return (
    <form className="entity-form" onSubmit={save}>
      <label className="form-field">
        Cargo / posición
        <input maxLength={120} value={form.position_title} onChange={(e) => change({ position_title: e.target.value })} />
      </label>
      <label className="form-field">
        Disponibilidad
        <select value={form.availability_status} onChange={(e) => change({ availability_status: e.target.value })}>
          <option value="">Sin estado</option>
          {conActual(DISPONIBILIDADES.map(([valor]) => valor), form.availability_status)
            .map((valor) => <option key={valor} value={valor}>{availLabel(valor)}</option>)}
        </select>
      </label>
      <label className="form-field">
        Seniority
        <select value={form.seniority} onChange={(e) => change({ seniority: e.target.value })}>
          <option value="">Sin indicar</option>
          {conActual(SENIORITIES, form.seniority).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <label className="form-field">
        Área
        <select value={form.area} onChange={(e) => change({ area: e.target.value })}>
          <option value="">Sin asignar</option>
          {conActual(AREAS, form.area).map((area) => <option key={area} value={area}>{area}</option>)}
        </select>
      </label>
      <div className="stack-row">
        <FotoFicha name={name} size="xxl" photo={form.photo_url} />
        <label className="form-field">
          Foto de perfil
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={uploading}
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              // Vacío para poder elegir otra vez el mismo archivo si falla.
              e.target.value = "";
            }}
          />
        </label>
        {uploading && <span className="muted-small" role="status">Subiendo…</span>}
      </div>
      <label className="form-field">
        URL de foto
        <input maxLength={500} value={form.photo_url} onChange={(e) => change({ photo_url: e.target.value })} placeholder="https://..." />
      </label>
      <label className="form-field">
        Skills
        <input value={form.skills} onChange={(e) => change({ skills: e.target.value })} placeholder="Separadas por coma: Python, AWS, Cisco" />
      </label>
      <label className="form-field">
        Bio / descripción profesional
        <textarea maxLength={255} value={form.bio} onChange={(e) => change({ bio: e.target.value })} rows={3} />
        <span className="muted-small">{form.bio.length} de 255 caracteres</span>
      </label>
      <div className="form-actions">
        <button className="button button-secondary" type="button" onClick={onClose}>Cancelar</button>
        <button className="button button-primary" type="submit" disabled={saving || uploading}>{saving ? "Guardando…" : "Guardar cambios"}</button>
      </div>
    </form>
  );
}
