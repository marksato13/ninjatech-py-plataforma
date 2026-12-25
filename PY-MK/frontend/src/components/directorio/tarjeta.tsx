import { useState } from "react";
import { Award } from "lucide-react";

import { ConMarca } from "@/components/ui/marca-icono";
import type { UserCertificationItem } from "@/lib/api";
import { formatDashboardRoleLabel, getRoleBadgeClass } from "@/lib/role-utils";

import { type AccionesDirectorio, EditarYEliminar, VerPerfil } from "./acciones";
import d from "./directorio.module.css";
import { Disponibilidad } from "./disponibilidad";
import type { PersonaDirectorio } from "./ficha";
import { FotoFicha } from "./foto-ficha";

function Certificacion({ cert }: { cert: UserCertificationItem }) {
  return (
    <span
      className={`tag ${d.cert}`}
      data-vencida={cert.is_expired || undefined}
      title={[cert.issuer, cert.is_expired && `vencida el ${cert.expires_at?.slice(0, 10)}`].filter(Boolean).join(", ")}
    >
      <Award size={16} aria-hidden="true" />
      {cert.name.length > 22 ? cert.name.slice(0, 22) + "…" : cert.name}
      {cert.is_expired && " · vencida"}
    </span>
  );
}

export function TarjetaPersona({ persona, acciones }: { persona: PersonaDirectorio; acciones: AccionesDirectorio }) {
  const { profile, user, name, skills, certificates } = persona;
  const [expanded, setExpanded] = useState(false);
  const role = user?.role_code || "collaborator";
  const vencidas = certificates.filter((cert) => cert.is_expired).length;

  return (
    <article className="card person-card">
      <div className="card-header">
        <FotoFicha name={name} size="lg" photo={profile.photo_url} />
        <div className="card-title">
          <strong>{name}</strong>
          {user && <span className="card-subtitle">{user.email || "Sin correo"}</span>}
        </div>
        <div className="card-badges">
          <span className={`badge badge-role ${getRoleBadgeClass(role)}`}>{formatDashboardRoleLabel(role)}</span>
          <Disponibilidad status={profile.availability_status} />
        </div>
      </div>

      <div className="card-meta">
        <div><span className="card-label">Cargo</span><span>{profile.position_title || "Sin cargo"}</span></div>
        <div><span className="card-label">Seniority</span><span>{profile.seniority || "—"}</span></div>
        {profile.area && <div><span className="card-label">Área</span><span>{profile.area}</span></div>}
        {certificates.length > 0 && (
          <div>
            <span className="card-label">Certificaciones</span>
            {/* Cuenta solo las vigentes: es lo que se lee como «equipo certificado». */}
            <span className={d.certTotal}>
              <Award size={12} aria-hidden="true" />
              {certificates.length - vencidas}
              {vencidas > 0 && <small>(+{vencidas} vencida{vencidas > 1 ? "s" : ""})</small>}
            </span>
          </div>
        )}
      </div>

      {certificates.length > 0 && (
        <div className="card-tags">
          {certificates.slice(0, 3).map((cert) => <Certificacion key={cert.id} cert={cert} />)}
          {certificates.length > 3 && <span className={`tag ${d.resto}`}>+{certificates.length - 3} más</span>}
        </div>
      )}

      {skills.length > 0 && (
        <div className="card-tags">
          {(expanded ? skills : skills.slice(0, 4)).map((sk) => (
            <span className="tag max-w-full whitespace-normal" key={sk}><ConMarca nombre={sk} size={13} /></span>
          ))}
          {skills.length > 4 && (
            <button type="button" className={`tag ${d.desplegar}`} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Ver menos" : `+${skills.length - 4} más`}
            </button>
          )}
        </div>
      )}

      <div className="card-actions">
        <VerPerfil persona={persona} onView={acciones.onView} />
        <EditarYEliminar persona={persona} acciones={acciones} />
      </div>
    </article>
  );
}
