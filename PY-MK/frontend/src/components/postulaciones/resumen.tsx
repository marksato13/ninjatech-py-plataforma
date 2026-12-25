import { fechaHora } from "@/components/portal/etiquetas";
import { ConMarca, ListaMarcas } from "@/components/ui/marca-icono";

import { EnlaceArchivo } from "./enlace-archivo";
import type { Ficha } from "./ficha";

export function Resumen({ ficha: { application, attachments } }: { ficha: Ficha }) {
  const cv = attachments.find((a) => a.file_url === application.cv_url);
  const datos = [
    ["Correo", application.email],
    ["Teléfono", application.phone || "Sin teléfono"],
    ["Rol deseado", application.desired_role || "Sin rol"],
    ["Origen", application.source || "Sin origen"],
    ["Fecha", fechaHora(application.created_at)],
  ];
  return (
    <>
      <h3>Datos del postulante</h3>
      <div className="card-meta">
        {datos.map(([nombre, valor]) => (
          <div key={nombre}>
            <span className="card-label">{nombre}</span>
            <span>{valor}</span>
          </div>
        ))}
        <div>
          <span className="card-label">Habilidades</span>
          <span>{application.skills_summary ? <ListaMarcas texto={application.skills_summary} /> : "Sin habilidades"}</span>
        </div>
      </div>
      {application.cv_url || application.portfolio_url ? (
        <div className="panel-actions panel-head-spaced">
          {application.cv_url ? (
            <EnlaceArchivo className="button button-ghost" url={application.cv_url} nombre={cv?.file_name ?? "cv.pdf"}>Ver CV</EnlaceArchivo>
          ) : null}
          {application.portfolio_url ? (
            <EnlaceArchivo className="button button-ghost" url={application.portfolio_url}>
              <ConMarca nombre="Ver portafolio" url={application.portfolio_url} />
            </EnlaceArchivo>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
