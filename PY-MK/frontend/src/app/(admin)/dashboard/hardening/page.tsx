"use client";

import { notFound } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, ListChecks } from "lucide-react";

import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import { EmptyState } from "@/components/ui/empty-state";
import { GraficoBarras } from "@/components/ui/grafico-barras";
import { rutaDisponible } from "@/lib/capsulas";
import { notifyError } from "@/lib/alerts";
import { RuleEvaluation, downloadHardeningPdf, evaluateHardening, getClients, getHardeningSummary } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { LoadingState } from "@/components/ui/query-state";

const RESULTADO: Record<RuleEvaluation["result"], { label: string; badge: string }> = {
  pass: { label: "Cumple", badge: "badge-active" },
  fail: { label: "No cumple", badge: "badge-rejected" },
  manual: { label: "Verificación manual", badge: "badge-pending" },
  not_applicable: { label: "No aplica", badge: "badge-draft" },
};
const COLUMNAS = "!grid-cols-[90px_minmax(0,2fr)_minmax(0,1fr)_170px_minmax(0,2.5fr)]";

export default function HardeningPage() {
  // Esta pantalla pertenece a la capsula "telemetria". Si esta
  // apagada, la ruta no existe: esconder el menu no basta, porque
  // adivinar la URL llega igual. Ver
  // DOCUMENTOS/ESTRATEGIA/10-MODULOS-ACTIVABLES.md
  if (!rutaDisponible("/dashboard/hardening")) notFound();
  const [clientId, setClientId] = useState<number | "">("");
  const [exporting, setExporting] = useState(false);
  const { data: clients = [], isLoading: clientsLoading, isError: clientsError } = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  const activeClientId = clientId === "" ? undefined : clientId;

  const { data: evaluations, isLoading, isError } = useQuery({
    queryKey: QK.hardeningEval(activeClientId),
    queryFn: () => evaluateHardening(activeClientId as number),
    enabled: activeClientId !== undefined,
  });
  const { data: summary, isError: summaryError } = useQuery({
    queryKey: QK.hardeningSummary(activeClientId),
    queryFn: () => getHardeningSummary(activeClientId as number),
    enabled: activeClientId !== undefined,
  });

  async function handleExport() {
    if (!activeClientId) return;
    setExporting(true);
    try {
      await downloadHardeningPdf(activeClientId, `gap_analysis_${activeClientId}.pdf`);
    } catch (err) {
      notifyError("No se pudo exportar", err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  }

  // Sin reglas evaluables el servidor devuelve 0, que se leería como incumplimiento total.
  const evaluables = summary ? summary.passed + summary.failed : 0;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Hardening técnico</h2>
        </div>
        {activeClientId && evaluations && evaluations.length > 0 ? (
          <button type="button" className="button button-secondary" disabled={exporting} onClick={handleExport}>
            {exporting ? "Exportando…" : "Exportar PDF"}
          </button>
        ) : null}
      </div>

      <AvisoSimulado>
        Las reglas automáticas se evalúan con consolas y eventos de ejemplo, no con los equipos del cliente. No
        entregues el PDF como resultado de una evaluación.
      </AvisoSimulado>

      <article className="panel filters-panel">
        <div className="flex flex-wrap items-end gap-4">
          <label className="form-field min-w-0 flex-[1_1_220px]">
            <span className="form-label">Cliente</span>
            <select className="input" value={clientId} onChange={(e) => setClientId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Elige un cliente</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
            </select>
          </label>
          <p className="muted-small m-0 flex-[2_1_280px]">
            Compara las consolas y los eventos del cliente con un catálogo de reglas técnicas. No sustituye a la Declaración de Aplicabilidad ISO 27001, que es manual.
          </p>
        </div>
      </article>

      {clientsError ? <p className="state-panel state-error" role="alert">No se pudo cargar la lista de clientes. Recarga la página.</p> : null}
      {!activeClientId && !clientsError && !clientsLoading && (
        clients.length === 0
          ? <EmptyState icon={Building2} title="Todavía no hay clientes" description="Registra un cliente para ver esta pantalla." />
          : <EmptyState icon={ListChecks} title="Elige un cliente" description="Verás qué reglas cumple, cuáles no y cuáles hay que revisar a mano." />
      )}
      {isLoading && <LoadingState>Evaluando reglas…</LoadingState>}
      {isError && <p className="state-panel state-error" role="alert">No se pudieron evaluar las reglas. Esto no significa que el cliente cumpla: recarga la página.</p>}
      {summaryError && !isError && <p className="state-panel state-error" role="alert">No se pudo cargar el resumen. El detalle por regla sí está disponible.</p>}

      {summary && summary.total > 0 && (
        <>
          <div className="marketing-grid marketing-grid--three">
            <div className="panel"><p className="eyebrow">Cumplimiento verificable</p><h3>{evaluables > 0 ? `${summary.compliance_percent} %` : "Sin datos"}</h3></div>
            <div className="panel"><p className="eyebrow">Reglas evaluadas</p><h3>{summary.passed} de {evaluables} cumplen</h3></div>
            <div className="panel"><p className="eyebrow">Sin evaluar</p><h3>{summary.manual} a mano, {summary.not_applicable} no aplican</h3></div>
          </div>
          <GraficoBarras
            forma="filas"
            titulo="Reglas por resultado"
            descripcion={`${summary.total} reglas del catálogo`}
            unidad="reglas"
            datos={[
              { nombre: "Cumple", valor: summary.passed },
              { nombre: "No cumple", valor: summary.failed },
              { nombre: "A mano", valor: summary.manual },
              { nombre: "No aplica", valor: summary.not_applicable },
            ]}
          />
        </>
      )}

      {evaluations && evaluations.length === 0 && (
        <EmptyState icon={ListChecks} title="El catálogo no tiene reglas" description="Sin reglas cargadas no se puede evaluar a ningún cliente." />
      )}
      {evaluations && evaluations.length > 0 && (
        <article className="panel">
          <div className="table-like">
            <div className={`table-row table-head ${COLUMNAS} max-[1100px]:!hidden`}>
              <span>Código</span><span>Regla</span><span>Categoría</span><span>Resultado</span><span>Evidencia</span>
            </div>
            {evaluations.map((evaluation) => {
              const resultado = RESULTADO[evaluation.result] ?? { label: evaluation.result, badge: "badge-draft" };
              return (
                <div className={`table-row items-center ${COLUMNAS} max-[1100px]:!grid-cols-1`} key={evaluation.rule.id}>
                  <strong>{evaluation.rule.code}</strong>
                  <span>{evaluation.rule.title}</span>
                  <span className="muted-small">{evaluation.rule.category}</span>
                  <span><span className={`badge ${resultado.badge}`}>{resultado.label}</span></span>
                  <span className="muted-small">{evaluation.evidence}</span>
                </div>
              );
            })}
          </div>
        </article>
      )}
    </section>
  );
}
