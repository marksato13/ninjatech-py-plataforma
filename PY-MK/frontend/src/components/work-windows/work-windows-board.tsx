"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getProjects, getWorkWindows, type ProjectItem, type WorkWindowItem, type WorkWindowStatus } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { DetalleVentana } from "./autorizacion";
import { PedirVentana } from "./formulario";
import { FiltrosVentanas, TableroVentanas } from "./tablero";
import s from "./ventanas.module.css";

export { WW_IMPACT, WW_STATUS } from "./datos";

type Props = {
  /** "staff": admin y colaborador piden y ejecutan. "client": el cliente aprueba o rechaza. */
  mode: "staff" | "client";
  /** Limita la vista a un proyecto (detalle de proyecto). */
  projectId?: number;
};

export function WorkWindowsBoard({ mode, projectId }: Props) {
  const user = getStoredUser();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";
  const queryClient = useQueryClient();
  const [filterStatus, setFilterStatus] = useState<WorkWindowStatus | "">("");
  const [filterProject, setFilterProject] = useState("");
  const [selected, setSelected] = useState<WorkWindowItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const filtros = useMemo(() => ({ project_id: projectId ?? (filterProject ? Number(filterProject) : undefined) }), [projectId, filterProject]);
  // El estado se filtra aqui: si lo hiciera el servidor, el aviso de pendientes
  // desapareceria al mirar otro estado.
  const { data: todas = [], isLoading, isFetching, error, refetch } = useQuery<WorkWindowItem[]>({
    queryKey: QK.workWindows(filtros),
    queryFn: () => getWorkWindows(filtros),
  });
  const { data: projects = [] } = useQuery<ProjectItem[]>({ queryKey: QK.projects(), queryFn: () => getProjects() });
  const projectName = (id: number) => projects.find((p) => p.id === id)?.name ?? `#${id}`;

  const windows = todas.filter((w) => !filterStatus || w.status === filterStatus);
  const pendientes = todas.filter((w) => w.status === "requested").length;
  const refrescar = () => queryClient.invalidateQueries({ queryKey: QK.workWindowsAll() });
  // En el portal el tablero es la página entera y cuelga del h1.
  const Titulo = mode === "client" && !projectId ? "h2" : "h3";

  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{mode === "client" ? "Autorizaciones" : "Gestión de cambios"}</p>
          <Titulo className="titulo-panel">{projectId ? "Ventanas de trabajo" : mode === "client" ? "Por autorizar y anteriores" : "Registro de ventanas"}</Titulo>
        </div>
        <FiltrosVentanas modo={mode} pendientes={pendientes} proyectos={projectId ? null : projects}
          filtros={{ estado: filterStatus, proyecto: filterProject }} onEstado={setFilterStatus} onProyecto={setFilterProject}
          onPedir={mode === "staff" ? () => setCreateOpen(true) : null} />
      </div>

      {mode === "client" && (
        <p className={`muted-small ${s.sinMargenArriba}`}>
          Antes de tocar algo que puede cortar tu servicio, te pedimos permiso aquí. Revisa qué se hará, cuándo y cómo
          se vuelve atrás si algo falla. Nada se ejecuta sin tu autorización. Las horas son de Lima.
        </p>
      )}

      <TableroVentanas ventanas={windows} nombreProyecto={projectName} onAbrir={setSelected}
        carga={{ cargando: isLoading, error, reintentando: isFetching, onReintentar: () => void refetch() }}
        vacio={filterStatus || filterProject ? "Ninguna ventana con estos filtros."
          : mode === "client" ? "No hay ventanas de trabajo en tus proyectos." : "No hay ventanas de trabajo registradas."} />

      {mode === "staff" && (
        <PedirVentana abierto={createOpen} onCerrar={() => setCreateOpen(false)} onPedida={refrescar} proyectoFijo={projectId} proyectos={projects} esAdmin={isAdmin} />
      )}
      <Modal isOpen={!!selected} title={selected?.title ?? "Ventana de trabajo"} onClose={() => setSelected(null)}>
        {selected && (
          <DetalleVentana key={selected.id} ventana={selected} modo={mode} proyecto={projectName(selected.project_id)}
            onCambio={(actualizada) => { refrescar(); setSelected(actualizada); }} />
        )}
      </Modal>
    </article>
  );
}
