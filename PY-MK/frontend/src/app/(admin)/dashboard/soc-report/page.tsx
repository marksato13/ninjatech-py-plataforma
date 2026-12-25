"use client";

import { notFound } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, HeartPulse } from "lucide-react";

import { AvisoSimulado } from "@/components/ui/aviso-simulado";
import { EmptyState } from "@/components/ui/empty-state";
import { rutaDisponible } from "@/lib/capsulas";
import { notifyError } from "@/lib/alerts";
import { downloadHealthScorePdf, getClients, getHealthScore } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { LoadingState } from "@/components/ui/query-state";

const COLOR: Record<string, string> = { "Saludable": "var(--success)", "Con observaciones": "var(--warning)", "Requiere atención": "var(--danger)" };
const COLUMNAS = "!grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)]";

export default function SocReportPage() {
  // Esta pantalla pertenece a la capsula "telemetria". Si esta
  // apagada, la ruta no existe: esconder el menu no basta, porque
  // adivinar la URL llega igual. Ver
  // DOCUMENTOS/ESTRATEGIA/10-MODULOS-ACTIVABLES.md
  if (!rutaDisponible("/dashboard/soc-report")) notFound();
  const [clientId, setClientId] = useState<number | "">("");
  const [exporting, setExporting] = useState(false);
  const { data: clients = [], isLoading: clientsLoading, isError: clientsError } = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  const activeClientId = clientId === "" ? undefined : clientId;

  const { data: score, isLoading, isError } = useQuery({
    queryKey: QK.healthScore(activeClientId),
    queryFn: () => getHealthScore(activeClientId as number),
    enabled: activeClientId !== undefined,
  });

  async function handleExport() {
    if (!activeClientId) return;
    setExporting(true);
    try {
      await downloadHealthScorePdf(activeClientId, `salud_seguridad_${activeClientId}.pdf`);
    } catch (err) {
      notifyError("No se pudo exportar", err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  }

  const color = (score && COLOR[score.label]) ?? "var(--muted)";

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Salud de seguridad</h2>
        </div>
        {activeClientId && score ? (
          <button type="button" className="button button-secondary" disabled={exporting} onClick={handleExport}>
            {exporting ? "Exportando…" : "Exportar PDF"}
          </button>
        ) : null}
      </div>

      <AvisoSimulado>
        El índice mezcla hallazgos de revisiones con reglas y eventos de ejemplo. Además, un equipo sin respuesta de
        las fuentes de vulnerabilidades cuenta como si no tuviera ninguna. No lo entregues al cliente.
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
            Parte de 100 y resta por hallazgos abiertos, reglas incumplidas, hosts de alto riesgo y CVE con alta probabilidad de explotación. Cada categoría tiene un tope.
          </p>
        </div>
      </article>

      {clientsError ? <p className="state-panel state-error" role="alert">No se pudo cargar la lista de clientes. Recarga la página.</p> : null}
      {!activeClientId && !clientsError && !clientsLoading && (
        clients.length === 0
          ? <EmptyState icon={Building2} title="Todavía no hay clientes" description="Registra un cliente para ver esta pantalla." />
          : <EmptyState icon={HeartPulse} title="Elige un cliente" description="Verás su índice de 0 a 100 y qué puntos se restan." />
      )}
      {isLoading && <LoadingState>Calculando el índice…</LoadingState>}
      {isError && <p className="state-panel state-error" role="alert">No se pudo calcular el índice. Esto no dice nada de la seguridad del cliente: recarga la página.</p>}

      {score && (
        <>
          <article className="panel text-center">
            <p className="m-0 text-[4rem] font-extrabold leading-none" style={{ color }}>
              {score.score}<span className="text-[1.2rem] font-semibold text-[color:var(--muted)]"> de 100</span>
            </p>
            <h3 className="mb-0 mt-2" style={{ color }}>{score.label}</h3>
            <p className="mx-auto mb-0 mt-3 max-w-[560px]">{score.narrative}</p>
          </article>

          <article className="panel">
            <div className="panel-head"><h3>Cómo se calcula</h3></div>
            <div className="table-like">
              <div className={`table-row table-head ${COLUMNAS} max-[700px]:!hidden`}>
                <span>Categoría</span><span>Cantidad</span><span>Puntos restados</span>
              </div>
              {score.breakdown.map((item) => (
                <div className={`table-row ${COLUMNAS} max-[700px]:!grid-cols-1`} key={item.category}>
                  <span>{item.category}</span>
                  <span><span className="min-[701px]:hidden">Cantidad: </span>{item.count}</span>
                  <span style={{ color: item.deduction > 0 ? "var(--danger)" : "var(--muted)" }}>
                    <span className="min-[701px]:hidden">Puntos restados: </span>{item.deduction > 0 ? `−${item.deduction}` : "0"}
                  </span>
                </div>
              ))}
            </div>
          </article>
        </>
      )}
    </section>
  );
}
