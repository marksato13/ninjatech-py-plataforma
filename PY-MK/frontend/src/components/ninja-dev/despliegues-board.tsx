"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Rocket } from "lucide-react";

import {
  createDeployment,
  deleteDeployment,
  getClientSystems,
  getDeployments,
  type Despliegue,
  type ResultadoDespliegue,
} from "@/lib/api";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { limaAUtc } from "@/lib/hora-lima";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { ENTORNO, RESULTADO, fechaCorta, mensajeError } from "./etiquetas";
import { DetalleDespliegue } from "./detalle-despliegue";
import { EntornoMarca } from "./entorno-marca";
import s from "./ninja-dev.module.css";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

const VACIO = {
  system_id: "",
  environment_id: "",
  version: "",
  summary: "",
  deployed_at: "",
  result: "ok" as ResultadoDespliegue,
  backup_done: false,
  smoke_test_passed: false,
  rollback_plan_written: false,
  rollback_plan: "",
};

type Props = {
  /** Limita el registro a un sistema (ficha del sistema). */
  systemId?: number;
};

/** 35-P-02: cada vez que algo sale a un entorno, queda escrito. */
export function DesplieguesBoard({ systemId }: Props) {
  const queryClient = useQueryClient();
  const role = getStoredUser()?.role;
  const isAdmin = role === "admin" || role === "super_admin";

  const [filtroSistema, setFiltroSistema] = useState("");
  const [filtroResultado, setFiltroResultado] = useState<ResultadoDespliegue | "">("");
  const [altaOpen, setAltaOpen] = useState(false);
  const [form, setForm] = useState({ ...VACIO, system_id: systemId ? String(systemId) : "" });
  const [saving, setSaving] = useState(false);
  const [sel, setSel] = useState<Despliegue | null>(null);

  const sistema = systemId ?? (filtroSistema ? Number(filtroSistema) : undefined);
  const filtros = useMemo(() => ({ system_id: sistema }), [sistema]);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: QK.deployments(filtros),
    queryFn: () => getDeployments(filtros),
  });
  const { data: sistemasData } = useQuery({
    queryKey: QK.clientSystems(undefined),
    queryFn: () => getClientSystems(),
  });
  const sistemas = sistemasData?.systems ?? [];
  const elegido = sistemas.find((x) => x.id === Number(form.system_id));

  const despliegues = (data?.deployments ?? []).filter((d) => !filtroResultado || d.result === filtroResultado);
  const entornoElegido = elegido?.environments.find((e) => e.id === Number(form.environment_id));
  const okAProdSinChecklist =
    entornoElegido?.kind === "prod" && form.result === "ok" && !(form.backup_done && form.smoke_test_passed);

  function refrescar() {
    queryClient.invalidateQueries({ queryKey: QK.deploymentsAll() });
  }

  async function registrar() {
    if (!form.system_id || !form.environment_id || !form.version.trim() || !form.summary.trim()) {
      notifyError("Faltan datos", "Sistema, entorno, versión y resumen son obligatorios.");
      return;
    }
    if (okAProdSinChecklist) {
      notifyError("Falta el checklist", "Un despliegue a producción que salió bien necesita respaldo y prueba de humo.");
      return;
    }
    setSaving(true);
    try {
      await createDeployment({
        system_id: Number(form.system_id),
        environment_id: Number(form.environment_id),
        version: form.version.trim(),
        summary: form.summary.trim(),
        deployed_at: limaAUtc(form.deployed_at),
        result: form.result,
        backup_done: form.backup_done,
        smoke_test_passed: form.smoke_test_passed,
        rollback_plan_written: form.rollback_plan_written,
        rollback_plan: form.rollback_plan.trim() || null,
      });
      refrescar();
      notifySuccess(
        "Despliegue registrado",
        entornoElegido?.kind === "prod" && form.result === "ok"
          ? "El cliente verá «Versión publicada» en la bitácora de su proyecto."
          : undefined,
      );
      setAltaOpen(false);
      setForm({ ...VACIO, system_id: systemId ? String(systemId) : "" });
    } catch (err) {
      notifyError("No se pudo registrar", mensajeError(err));
    } finally {
      setSaving(false);
    }
  }

  async function quitar(d: Despliegue) {
    const ok = await confirmAction({
      title: "¿Quitar este registro?",
      text: "Solo para un registro erróneo. Si ya publicó un avance en la bitácora, ese avance se queda.",
      confirmText: "Quitar",
    });
    if (!ok) return;
    try {
      await deleteDeployment(d.id);
      refrescar();
      setSel(null);
      notifySuccess("Registro quitado");
    } catch (err) {
      notifyError("No se pudo quitar", mensajeError(err));
    }
  }

  const check = (k: "backup_done" | "smoke_test_passed" | "rollback_plan_written", texto: string) => (
    <label className={s.check}>
      <input type="checkbox" checked={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.checked }))} />
      {texto}
    </label>
  );

  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Ninja Dev</p>
          <h3>{systemId ? "Despliegues" : "Registro de despliegues"}</h3>
        </div>
        <div className={s.barra}>
          {!systemId && (
            <label className={s.filtro}>Sistema
              <select value={filtroSistema} onChange={(e) => setFiltroSistema(e.target.value)}>
                <option value="">Todos los sistemas</option>
                {sistemas.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          )}
          <label className={s.filtro}>Resultado
            <select value={filtroResultado} onChange={(e) => setFiltroResultado(e.target.value as ResultadoDespliegue | "")}>
              <option value="">Todos los resultados</option>
              {(Object.keys(RESULTADO) as ResultadoDespliegue[]).map((k) => (
                <option key={k} value={k}>{RESULTADO[k].label}</option>
              ))}
            </select>
          </label>
          {data?.can_register && (
            <button className="button button-primary" type="button" onClick={() => setAltaOpen(true)} style={{ gap: 6 }}>
              <Rocket size={14} /> Registrar despliegue
            </button>
          )}
        </div>
      </div>

      {isLoading ? (
        <LoadingState>Cargando…</LoadingState>
      ) : error ? (
        <ErrorState onRetry={() => void refetch()} retrying={isFetching}>No se pudieron cargar los despliegues: {mensajeError(error)}</ErrorState>
      ) : despliegues.length === 0 ? (
        <EmptyState
          icon={Rocket}
          title={filtroResultado || filtroSistema
            ? "Ningún despliegue con estos filtros."
            : `No hay despliegues registrados${systemId ? " para este sistema" : ""}.`}
        />
      ) : (
        <div className={`table-like ${s.lista}`}>
          <div className={`table-row table-head ${s.fila} ${s.despliegues} ${s.sinClic} ${s.cabecera}`}>
            <span>Versión</span>
            <span>Entorno</span>
            <span>Qué cambió</span>
            <span>Cuándo</span>
            <span>Resultado</span>
          </div>
          {despliegues.map((d) => (
            <button
              key={d.id}
              type="button"
              className={`table-row ${s.fila} ${s.despliegues}`}
              onClick={() => setSel(d)}
            >
              <span>
                <div className={s.nombre}>{d.version}</div>
                <div className="muted-small">{d.system_name}</div>
              </span>
              <span><span className={`badge ${ENTORNO[d.environment_kind].cls}`}><EntornoMarca despliegue={d} sistemas={sistemas} /></span></span>
              <span className={s.celda}>{d.summary}</span>
              <span className={s.celda}>{fechaCorta(d.deployed_at)}</span>
              <span><span className={`badge ${RESULTADO[d.result].cls}`}>{RESULTADO[d.result].label}</span></span>
            </button>
          ))}
        </div>
      )}

      {/* ── Detalle ── */}
      <Modal isOpen={!!sel} title={sel ? `${sel.system_name} · ${sel.version}` : "Despliegue"} onClose={() => setSel(null)}>
        {sel && (
          <DetalleDespliegue key={sel.id} despliegue={sel} sistemas={sistemas} puedeQuitar={isAdmin}
            onCorregido={(d) => { refrescar(); setSel(d); }} onQuitar={() => quitar(sel)} />
        )}
      </Modal>

      {/* ── Registrar ── */}
      <Modal isOpen={altaOpen} title="Registrar despliegue" onClose={() => setAltaOpen(false)}>
        <div className="entity-form">
          {!systemId && (
            <label>Sistema
              <select value={form.system_id} onChange={(e) => setForm((f) => ({ ...f, system_id: e.target.value, environment_id: "" }))}>
                <option value="">Elige un sistema</option>
                {sistemas.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          )}
          <label>Entorno
            <select value={form.environment_id} onChange={(e) => setForm((f) => ({ ...f, environment_id: e.target.value }))} disabled={!elegido}>
              <option value="">{elegido && elegido.environments.length === 0 ? "El sistema no tiene entornos" : "Elige un entorno"}</option>
              {elegido?.environments.map((e) => (
                <option key={e.id} value={e.id}>{ENTORNO[e.kind].label}{e.url ? ` · ${e.url}` : ""}</option>
              ))}
            </select>
          </label>
          <label>Versión
            <input value={form.version} onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))} placeholder="Etiqueta o SHA corto" maxLength={60} />
          </label>
          <label>Qué cambió, en palabras del cliente
            <textarea value={form.summary} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} rows={3} maxLength={500} />
          </label>
          <div className={s.dosColumnas}>
            <label className="muted-small">
              Resultado
              <select value={form.result} onChange={(e) => setForm((f) => ({ ...f, result: e.target.value as ResultadoDespliegue }))}>
                {(Object.keys(RESULTADO) as ResultadoDespliegue[]).map((k) => (
                  <option key={k} value={k}>{RESULTADO[k].label}</option>
                ))}
              </select>
            </label>
            <label className="muted-small">
              Cuándo, en hora de Lima (vacío = ahora)
              <input
                type="datetime-local"
                value={form.deployed_at}
                onChange={(e) => setForm((f) => ({ ...f, deployed_at: e.target.value }))}
              />
            </label>
          </div>
          {check("backup_done", "Respaldo hecho antes de desplegar")}
          {check("smoke_test_passed", "La prueba de humo pasó")}
          {check("rollback_plan_written", "Plan de vuelta atrás escrito")}
          <label>Cómo se revierte (sin claves: solo dónde están)
            <textarea value={form.rollback_plan} onChange={(e) => setForm((f) => ({ ...f, rollback_plan: e.target.value }))} rows={2} />
          </label>
          {okAProdSinChecklist && (
            <p className={s.peligro} style={{ margin: 0 }}>
              A producción y «salió bien»: marca el respaldo y la prueba de humo.
            </p>
          )}
          <button className="button button-primary" type="button" disabled={saving} onClick={registrar}>
            {saving ? "Guardando…" : "Guardar despliegue"}
          </button>
        </div>
      </Modal>
    </article>
  );
}
