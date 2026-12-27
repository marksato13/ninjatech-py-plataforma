"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import {
  abrirVersionRequisitos, crearRequisito, editarRequisito, editarResumenRequisitos, getRequisitos,
  type Requisito, type RequisitoInput, type VistaRequisitos,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { useProjectEvidence } from "@/components/proyectos/evidencias";
import { LoadingState } from "@/components/ui/query-state";
import { ApprovalSettings } from "./aprobacion";
import { AccionesBorrador, AccionesRequisito } from "./borrador";
import { Contenido, Insignia, VersionesAnteriores } from "./contenido";
import { approvalMessage, evidenciasPorCodigo, VACIO, type Modo } from "./datos";
import { FormularioRequisito, ResumenVersion } from "./edicion";
import { RespuestaCliente } from "./respuesta";
import s from "./requisitos.module.css";

/**
 * Levantamiento de requisitos. Qué botones salen lo decide la API
 * (`can_write`, `can_send`, `can_decide`) y el estado de la versión.
 * Equipo y cliente comparten esta pantalla; lo que es solo del equipo va en sus propias piezas.
 */
export function Requisitos({ projectId, modo }: { projectId: number; modo: Modo }) {
  const queryClient = useQueryClient();
  const clave = QK.levantamiento(projectId);
  const [editando, setEditando] = useState<Requisito | null>(null);
  const [form, setForm] = useState<RequisitoInput | null>(null);
  const [resumen, setResumen] = useState<string | null>(null);
  // Versión sobre la que se abrió un formulario: si deja de ser la actual, no se muestra.
  const [versionForm, setVersionForm] = useState<number | null>(null);

  const { data: vista, isLoading, isFetching, error, refetch } = useQuery<VistaRequisitos>({
    queryKey: clave,
    queryFn: () => getRequisitos(projectId),
    enabled: Number.isFinite(projectId) && projectId > 0,
  });
  const evidence = useProjectEvidence(projectId, modo);

  // Todas las acciones devuelven la vista completa. Si fallan, se vuelve a leer:
  // lo normal es que otra persona haya enviado o respondido entre medias.
  const accion = useMutation({
    mutationFn: ({ hacer }: { hacer: () => Promise<VistaRequisitos>; hecho: string; alTerminar?: () => void }) => hacer(),
    onSuccess: (v, { hecho, alTerminar }) => {
      queryClient.setQueryData(clave, v);
      queryClient.invalidateQueries({ queryKey: QK.acceptanceCoverage(projectId) });
      // Un código borrado puede volver a usarse: las evidencias guardadas apuntarían a otro requisito.
      queryClient.resetQueries({ queryKey: QK.projectEvidence(projectId) });
      if (modo === "equipo") queryClient.invalidateQueries({ queryKey: QK.acceptance(projectId) });
      if (v.approval) {
        void queryClient.invalidateQueries({ queryKey: QK.projectPlan(projectId) });
        void queryClient.invalidateQueries({ queryKey: QK.tracking(projectId) });
      }
      notifySuccess(hecho);
      alTerminar?.();
    },
    onError: (err) => {
      queryClient.invalidateQueries({ queryKey: clave });
      notifyError("No se pudo completar", err instanceof Error ? err.message : undefined);
    },
  });
  const ocupado = accion.isPending;
  const ejecutar = (hacer: () => Promise<VistaRequisitos>, hecho: string, alTerminar?: () => void) => accion.mutate({ hacer, hecho, alTerminar });

  if (isLoading) return <LoadingState>Cargando requisitos…</LoadingState>;
  if (error && !vista) {
    return (
      <div className={`panel ${s.aviso}`}>
        <p className="form-error" role="alert">No se pudieron cargar los requisitos.</p>
        <button className="button button-secondary" type="button" disabled={isFetching} onClick={() => refetch()}>Reintentar</button>
      </div>
    );
  }
  if (!vista) return null;

  const evidenceByCode = evidenciasPorCodigo(evidence.query.isError ? [] : evidence.items ?? []);
  const [actual, ...anteriores] = vista.versions;
  // En el portal, un proyecto sin nada enviado no muestra la sección.
  if (modo === "cliente" && !actual) return null;
  const escribible = vista.can_write && actual?.status === "borrador";
  const puedeAbrir = vista.can_write && (!actual || actual.status === "aprobado" || actual.status === "observado");
  const canRespond = modo === "cliente" && vista.can_decide && actual?.status === "enviado";
  const waitingMessage = approvalMessage(vista, modo, canRespond);
  const formVigente = escribible && versionForm === actual?.id;
  const cerrarForm = () => { setForm(null); setEditando(null); };
  const abrirForm = (i: Requisito | null) => {
    if (!actual) return;
    setVersionForm(actual.id);
    setResumen(null);
    setEditando(i);
    setForm(i ? { kind: i.kind, title: i.title, detail: i.detail ?? "", priority: i.priority, source_note: i.source_note ?? "" } : VACIO);
  };

  function guardar() {
    if (!form || !actual) return;
    const { kind, ...resto } = { ...form, title: form.title.trim(), detail: form.detail?.trim() || null, source_note: form.source_note?.trim() || null };
    const id = editando?.id;
    ejecutar(() => (id ? editarRequisito(id, resto) : crearRequisito(actual.id, { kind, ...resto })), id ? "Requisito guardado" : "Requisito añadido", cerrarForm);
  }

  return (
    <article className={`panel ${s.pila}`}>
      <div className={`panel-head ${s.cabecera}`}>
        <div className={s.titular}>
          <h3 className={s.sinMargen}>{modo === "cliente" ? "Lo que vamos a construir" : "Requisitos del proyecto"}</h3>
          {actual ? <div className={s.version}><span className="muted-small">Versión {actual.number}</span><Insignia v={actual} /></div> : null}
        </div>
        {puedeAbrir ? (
          <button className="button button-primary" type="button" disabled={ocupado} onClick={() => ejecutar(() => abrirVersionRequisitos(projectId), "Borrador creado")}>
            <Plus size={14} aria-hidden="true" /> {actual ? "Preparar otra versión" : "Empezar levantamiento"}
          </button>
        ) : null}
        {escribible ? (
          <button className="button button-primary" type="button" disabled={ocupado} onClick={() => abrirForm(null)}>
            <Plus size={14} aria-hidden="true" /> Añadir requisito
          </button>
        ) : null}
      </div>

      {error ? (
        <div className={s.aviso} role="status">
          <p className="form-error m-0">No se pudieron actualizar los requisitos. Ves lo último que se cargó.</p>
          <button className="button button-secondary button-sm" type="button" disabled={isFetching} onClick={() => refetch()}>Reintentar</button>
        </div>
      ) : null}
      {evidence.query.isError ? (
        <div className={s.aviso} role="status">
          <p className="muted-small m-0">No se pudieron cargar las evidencias de los requisitos.</p>
          <button className="button button-ghost button-sm" type="button" onClick={() => void evidence.query.refetch()}>Reintentar evidencias</button>
        </div>
      ) : null}
      {modo === "equipo" && vista.can_send && <ApprovalSettings key={projectId} projectId={projectId} />}
      {waitingMessage && <p className="muted-small m-0">{waitingMessage}</p>}

      {!actual ? (
        <div className="empty-state">Aún no hay requisitos. Escríbelos en un borrador y envíalo para que el cliente lo apruebe.</div>
      ) : (
        <>
          {vista.approved_number !== null && vista.approved_number !== actual.number ? (
            <p className={`muted-small ${s.sinMargen}`}>
              {vista.approval ? `Versión anterior aprobada · v${vista.approved_number}` : `Sigue vigente la versión ${vista.approved_number}, aprobada, hasta que se apruebe otra.`}
            </p>
          ) : null}
          {escribible && actual.items.length === 0 ? <div className="empty-state">El borrador está vacío. Añade al menos un requisito para poder enviarlo.</div> : null}
          <Contenido v={actual} modo={modo} evidenceByCode={evidenceByCode}
            acciones={escribible ? (i) => <AccionesRequisito requisito={i} ocupado={ocupado} onEditar={() => abrirForm(i)} ejecutar={ejecutar} /> : undefined} />
          {escribible ? (
            <AccionesBorrador version={actual} puedeEnviar={vista.can_send} ocupado={ocupado} ejecutar={ejecutar}
              onResumen={() => { setVersionForm(actual.id); cerrarForm(); setResumen(actual.summary ?? ""); }} />
          ) : null}
          {canRespond ? <RespuestaCliente version={actual} ocupado={ocupado} ejecutar={ejecutar} /> : null}
        </>
      )}

      <VersionesAnteriores versiones={anteriores} modo={modo} evidenceByCode={evidenceByCode} />
      {modo === "equipo" ? (
        <>
          <FormularioRequisito abierto={form !== null && formVigente} form={form} editando={editando} ocupado={ocupado} onCambio={setForm} onGuardar={guardar} onCerrar={cerrarForm} />
          <ResumenVersion abierto={resumen !== null && formVigente} resumen={resumen} ocupado={ocupado} onCambio={setResumen} onCerrar={() => setResumen(null)}
            onGuardar={() => actual && ejecutar(() => editarResumenRequisitos(actual.id, resumen?.trim() || null), "Resumen guardado", () => setResumen(null))} />
        </>
      ) : null}
    </article>
  );
}
