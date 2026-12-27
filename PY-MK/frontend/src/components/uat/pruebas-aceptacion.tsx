"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import {
  createAcceptanceCase, decideAcceptanceCase, deleteAcceptanceCase, getAcceptanceCases, getAcceptanceCoverage, prepararActa,
  updateAcceptanceCase, updateAcceptanceCaseRequirements, type CasoAceptacion, type CasoAceptacionInput, type VistaAceptacion,
} from "@/lib/api";
import { askReason, confirmApprove, confirmDelete, notifyError, notifySuccess, notifyWarning } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { AccionesEquipo, CuerpoCaso, DecisionCliente } from "./caso";
import { Cobertura } from "./cobertura";
import { casoValido, mismosCampos, posicionAlMover, VACIO, type Modo } from "./datos";
import { FormularioCaso } from "./edicion";
import { AvisoActa, Progreso, Resumen } from "./resumen";
import s from "./uat.module.css";

/**
 * 35-P-05: pruebas de aceptación (UAT).
 *
 * El equipo escribe los casos (qué hacer y qué debería pasar); el cliente los
 * prueba y los aprueba u observa. Con todos aprobados, el proyecto está listo
 * para el acta de conformidad. Qué botones salen lo decide la API
 * (`can_manage`, `can_decide`), no el rol que creemos tener.
 */
export function PruebasAceptacion({ projectId, modo }: { projectId: number; modo: Modo }) {
  const queryClient = useQueryClient();
  const esAdmin = ["admin", "super_admin"].includes(getStoredUser()?.role ?? "");
  const [editando, setEditando] = useState<CasoAceptacion | null>(null);
  const [formAbierto, setFormAbierto] = useState(false);
  const [form, setForm] = useState<CasoAceptacionInput>(VACIO);
  const [codigos, setCodigos] = useState<string[]>([]);

  const { data: vista, isLoading, isFetching, error, refetch } = useQuery<VistaAceptacion>({
    queryKey: QK.acceptance(projectId),
    queryFn: () => getAcceptanceCases(projectId),
    enabled: Number.isFinite(projectId) && projectId > 0,
  });
  const cobertura = useQuery({
    queryKey: QK.acceptanceCoverage(projectId),
    queryFn: () => getAcceptanceCoverage(projectId),
    enabled: modo === "equipo" && vista?.can_manage === true,
  });

  const soloRequisitos = editando?.status === "aprobado";
  const cambiosCaso = !editando || (!soloRequisitos && !mismosCampos(editando, form));
  const codigosAnteriores = editando?.requirement_codes ?? [];
  const cambiosRequisitos = modo === "equipo" && (
    codigos.length !== codigosAnteriores.length || codigos.some((codigo) => !codigosAnteriores.includes(codigo))
  );

  const guardarVista = (v: VistaAceptacion) => {
    queryClient.setQueryData(QK.acceptance(projectId), v);
    queryClient.invalidateQueries({ queryKey: QK.acceptance(projectId) });
    if (modo === "equipo") queryClient.invalidateQueries({ queryKey: QK.acceptanceCoverage(projectId) });
  };
  const fallo = (titulo: string) => (err: unknown) => notifyError(titulo, err instanceof Error ? err.message : undefined);

  const guardar = useMutation({
    mutationFn: async () => {
      const idsAnteriores = new Set(vista?.cases.map((caso) => caso.id));
      const guardada = cambiosCaso
        ? await (editando ? updateAcceptanceCase(editando.id, form) : createAcceptanceCase(projectId, form))
        : undefined;
      if (!cambiosRequisitos) return { vista: guardada };

      let id = editando?.id;
      if (id === undefined && guardada) {
        // El alta devuelve toda la vista. Solo enlaza si hay un único caso nuevo que coincide.
        const nuevos = guardada.cases.filter((caso) => !idsAnteriores.has(caso.id) && mismosCampos(caso, form));
        if (nuevos.length === 1) id = nuevos[0].id;
      }
      if (id === undefined) return { vista: guardada, aviso: "No se pudo identificar el caso nuevo." };

      try {
        return { vista: await updateAcceptanceCaseRequirements(id, codigos) };
      } catch (err) {
        if (!guardada) throw err;
        return { vista: guardada, aviso: err instanceof Error ? err.message : "Vuelve a intentar el enlace." };
      }
    },
    onSuccess: ({ vista: actualizada, aviso }) => {
      if (actualizada) guardarVista(actualizada);
      if (aviso !== undefined) {
        notifyWarning(editando ? "Caso actualizado, requisitos sin guardar" : "Caso creado, requisitos sin guardar", aviso);
        if (editando) {
          setEditando(actualizada?.cases.find((caso) => caso.id === editando.id) ?? editando);
          return;
        }
      } else {
        notifySuccess(cambiosCaso ? (editando ? "Caso actualizado" : "Caso añadido") : "Requisitos guardados");
      }
      setFormAbierto(false);
      setEditando(null);
    },
    onError: fallo(cambiosCaso ? "No se pudo guardar el caso" : "No se pudieron guardar los requisitos"),
  });

  const mover = useMutation({
    mutationFn: async ({ a, b }: { a: CasoAceptacion; b: CasoAceptacion }) => {
      const posA = posicionAlMover(a, b);
      await updateAcceptanceCase(b.id, { position: a.position });
      return updateAcceptanceCase(a.id, { position: posA });
    },
    onSuccess: guardarVista,
    onError: fallo("No se pudo reordenar"),
  });

  const quitar = useMutation({
    mutationFn: (id: number) => deleteAcceptanceCase(id),
    onSuccess: (v) => {
      notifySuccess("Caso quitado");
      guardarVista(v);
    },
    onError: fallo("No se pudo quitar el caso"),
  });

  const decidir = useMutation({
    mutationFn: (v: { id: number; decision: "aprobado" | "observado"; note: string | null }) =>
      decideAcceptanceCase(v.id, { decision: v.decision, note: v.note }),
    onSuccess: (v, vars) => {
      notifySuccess(vars.decision === "aprobado" ? "Caso aprobado" : "Observación enviada al equipo");
      guardarVista(v);
    },
    onError: fallo("No se pudo registrar tu decisión"),
  });

  const acta = useMutation({
    mutationFn: () => prepararActa(projectId),
    onSuccess: () => {
      notifySuccess("Acta preparada", "Está en Documentos como borrador interno. Complétala y publícala.");
      queryClient.invalidateQueries({ queryKey: QK.projectDocs({ project_id: projectId }) });
    },
    onError: fallo("No se pudo preparar el acta"),
  });

  function abrirNuevo() {
    setEditando(null);
    setForm(VACIO);
    setCodigos([]);
    setFormAbierto(true);
  }

  function abrirEdicion(c: CasoAceptacion) {
    setEditando(c);
    setForm({ title: c.title, steps: c.steps, expected: c.expected });
    setCodigos(c.requirement_codes ?? []);
    setFormAbierto(true);
  }

  function cerrarForm() {
    if (guardar.isPending) return;
    setFormAbierto(false);
    setEditando(null);
  }

  function cambiarRequisito(codigo: string, marcado: boolean) {
    setCodigos((actuales) => marcado ? [...actuales, codigo] : actuales.filter((actual) => actual !== codigo));
  }

  async function aprobar(c: CasoAceptacion) {
    const ok = await confirmApprove({
      title: "¿Funciona como se esperaba?",
      text: `«${c.title}» quedará aprobado y formará parte del acta de conformidad. Después no se puede cambiar.`,
      confirmText: "Aprobar caso",
    });
    if (ok) decidir.mutate({ id: c.id, decision: "aprobado", note: null });
  }

  async function observar(c: CasoAceptacion) {
    const note = await askReason({
      title: "¿Qué no funcionó?",
      text: "El equipo verá tu observación, lo corregirá y te pedirá que lo pruebes otra vez.",
      placeholder: "Por ejemplo: al guardar sale un error y no aparece en la lista",
      confirmText: "Enviar observación",
    });
    if (note !== null) decidir.mutate({ id: c.id, decision: "observado", note });
  }

  async function confirmarQuitar(c: CasoAceptacion) {
    const ok = await confirmDelete({ title: `¿Quitar «${c.title}»?`, text: "El caso desaparece de las pruebas de aceptación." });
    if (ok) quitar.mutate(c.id);
  }

  if (isLoading) return <LoadingState>Cargando pruebas de aceptación…</LoadingState>;
  if (error) {
    // El cliente sin casos o un colaborador ajeno al proyecto: sin ruido en su página.
    if (modo === "cliente") return null;
    return <ErrorState onRetry={() => void refetch()} retrying={isFetching}>{error instanceof Error ? error.message : "No se pudieron cargar las pruebas"}</ErrorState>;
  }
  if (!vista) return null;
  // En el portal, un proyecto sin casos no muestra la sección.
  if (modo === "cliente" && vista.cases.length === 0) return null;

  const ocupado = mover.isPending || decidir.isPending || quitar.isPending;
  const valido = soloRequisitos || casoValido(form);

  return (
    <article id="pruebas-aceptacion" className={`panel ${s.panel} ${modo === "equipo" ? s.panelEquipo : ""}`}>
      <div className={`panel-head ${s.cabecera}`}>
        <div className={s.titular}>
          <p className="eyebrow m-0">Pruebas de aceptación</p>
          <h3 className={s.sinMargen}>{modo === "cliente" ? "Prueba lo entregado" : "Casos de prueba del cliente"}</h3>
          {vista.cases.length > 0 ? <Resumen vista={vista} /> : null}
        </div>
        {vista.can_manage ? (
          <button className="button button-primary" type="button" onClick={abrirNuevo}>
            <Plus size={14} aria-hidden="true" /> Añadir caso
          </button>
        ) : null}
      </div>

      {vista.cases.length > 0 ? <Progreso vista={vista} /> : null}
      <AvisoActa vista={vista} modo={modo} accion={vista.can_manage ? (
        <button className="button button-secondary button-sm" type="button" disabled={acta.isPending} onClick={() => acta.mutate()}>
          {acta.isPending ? "Preparando…" : "Preparar acta"}
        </button>
      ) : null} />

      {modo === "cliente" && vista.can_decide && !vista.summary.ready_for_signoff ? (
        <p className={`muted-small ${s.sinMargen}`}>Sigue los pasos de cada caso y dinos si el resultado es el esperado.</p>
      ) : null}

      {modo === "equipo" && vista.can_manage ? <Cobertura consulta={cobertura} casos={vista.cases} /> : null}

      {vista.cases.length === 0 ? (
        <div className="empty-state">
          Aún no hay casos. Escribe qué debe probar el cliente y qué debería ver; cuando los apruebe todos, el proyecto queda listo para el acta.
        </div>
      ) : (
        <div className={`stack-list ${s.lista}`}>
          {vista.cases.map((c, i) => (
            <div key={c.id} className={s.tarjeta}>
              <CuerpoCaso caso={c} indice={i} />
              {vista.can_manage ? (
                <AccionesEquipo caso={c} modo={modo} primero={i === 0} ultimo={i === vista.cases.length - 1} puedeQuitar={esAdmin} ocupado={ocupado} on={{
                  subir: () => mover.mutate({ a: c, b: vista.cases[i - 1] }),
                  bajar: () => mover.mutate({ a: c, b: vista.cases[i + 1] }),
                  editar: () => abrirEdicion(c),
                  quitar: () => confirmarQuitar(c),
                }} />
              ) : null}
              {vista.can_decide && c.status !== "aprobado" ? <DecisionCliente ocupado={ocupado} onAprobar={() => aprobar(c)} onObservar={() => observar(c)} /> : null}
            </div>
          ))}
        </div>
      )}

      {vista.can_manage ? (
        <FormularioCaso abierto={formAbierto} editando={editando} form={form} onCambio={(cambio) => setForm((f) => ({ ...f, ...cambio }))} soloRequisitos={soloRequisitos}
          requisitos={modo === "equipo" ? { consulta: cobertura, codigos, cambiar: cambiarRequisito } : null}
          estado={{ valido, guardando: guardar.isPending }}
          on={{ enviar: () => (cambiosCaso || cambiosRequisitos ? guardar.mutate() : cerrarForm()), cerrar: cerrarForm }} />
      ) : null}
    </article>
  );
}
