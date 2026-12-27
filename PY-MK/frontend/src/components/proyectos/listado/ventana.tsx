import Link from "next/link";
import type { ReactNode } from "react";
import type { AreaItem, ProductItem, ProjectItem, ProjectTypeItem, ServiceItem } from "@/lib/api";
import { getProjectStatusLabel } from "@/lib/labels";
import { Modal } from "@/components/ui/modal";
import { EditarProyecto } from "@/components/proyectos/editar-proyecto";
import { EquipoProyecto } from "@/components/proyectos/equipo-proyecto";
import { fechaCorta } from "@/components/proyectos/tarjeta-proyecto";

export type QueVentana = "ver" | "editar" | "equipo";

type Props = {
  proyecto: ProjectItem | null;
  que: QueVentana | null;
  onCambiar: (que: QueVentana) => void;
  onCerrar: () => void;
  onGuardado: (proyecto: ProjectItem) => void;
  catalogos: { areas: AreaItem[]; tipos: ProjectTypeItem[]; servicios: ServiceItem[]; productos: ProductItem[] };
  permisos: { esAdmin: boolean; gestiona: boolean };
  datos: { cliente: string; etiqueta: (que: "tipo" | "area" | "servicio" | "producto") => string | undefined; equipo: ReactNode | null };
};

/** Ver, editar o gestionar el equipo de un proyecto sin salir del listado. */
export function VentanaProyecto({ proyecto, que, onCambiar, onCerrar, onGuardado, catalogos, permisos, datos }: Props) {
  const titulo = !proyecto ? undefined : que === "editar" ? `Editar ${proyecto.name}` : que === "equipo" ? `Equipo de ${proyecto.name}` : proyecto.name;
  return (
    <Modal isOpen={!!proyecto} title={titulo} onClose={onCerrar}
      footer={proyecto && que === "ver" ? (
        <>
          {permisos.esAdmin ? <button className="button button-ghost" type="button" onClick={() => onCambiar("editar")}>Editar</button> : null}
          <Link className="button button-primary" href={`/dashboard/projects/${proyecto.id}`}>Abrir proyecto</Link>
        </>
      ) : undefined}>
      {proyecto && que === "editar" ? (
        <EditarProyecto key={proyecto.id} proyecto={proyecto} areas={catalogos.areas} tipos={catalogos.tipos} servicios={catalogos.servicios} productos={catalogos.productos}
          onGuardado={(nuevo) => { onGuardado(nuevo); onCerrar(); }} onCancelar={onCerrar} />
      ) : null}
      {proyecto && que === "equipo" && permisos.gestiona ? <EquipoProyecto proyectoId={proyecto.id} /> : null}
      {proyecto && que === "ver" ? (
        <div className="card-meta">
          {([
            ["Estado", getProjectStatusLabel(proyecto.status)],
            ["Línea", proyecto.line_name || "Sin línea"],
            ["Cliente", datos.cliente],
            ["Tipo", datos.etiqueta("tipo") || "Sin tipo"],
            ["Área", datos.etiqueta("area") || "Sin área"],
            ["Servicio", datos.etiqueta("servicio") || "Sin servicio"],
            ["Producto", datos.etiqueta("producto") || "Sin producto"],
            ["Presupuesto", proyecto.budget_label || "Por completar"],
            ["Inicio", fechaCorta(proyecto.start_date) || "Por completar"],
            ["Fin", fechaCorta(proyecto.end_date) || "Por completar"],
            ...(datos.equipo !== null ? [["Equipo", datos.equipo] as const] : []),
            ["Descripción", proyecto.description || "Sin descripción"],
          ] as const).map(([k, v]) => (
            <div key={k}>
              <span className="card-label">{k}</span>
              {typeof v === "string" ? <span>{v}</span> : v}
            </div>
          ))}
        </div>
      ) : null}
    </Modal>
  );
}
