"use client";

import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  HostScore,
  RiskAsset,
  RiskCatalogItem,
  RiskItem,
  createRiskThreat,
  createRiskVulnerability,
  getClients,
  getHostScores,
  getRiskAssets,
  getRiskHeatmap,
  getRiskThreats,
  getRiskVulnerabilities,
  updateRiskFactors,
} from "@/lib/api";
import { capsulaActiva } from "@/lib/capsulas";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { riskTone, SEVERITY_LABEL } from "@/components/ui/severity";
import { getStoredUser } from "@/lib/auth";
import { AssetDialog } from "./asset-dialog";
import { AssetList } from "./asset-list";
import { RiskDialog } from "./risk-dialog";
import { RiskThreshold } from "./risk-threshold";
import { RiskTreatment } from "./risk-treatment";

// Las consolas (integrations) y la puntuacion por host son de la capsula de
// telemetria. Apagada, sus rutas no existen en el backend: no se consultan ni se
// muestra lo que depende de ellas.
const TELEMETRIA = capsulaActiva("telemetria");

const LEVELS = [1, 2, 3, 4, 5];

const emptyCatalogForm = { code: "", name: "", category: "" };

function errorText(error: unknown) {
  return error instanceof Error ? error.message : undefined;
}

export default function RisksPage() {
  const queryClient = useQueryClient();
  const [clientFilter, setClientFilter] = useState<number | "">("");
  const [dialog, setDialog] = useState<"asset" | "risk" | RiskAsset | null>(null);
  const [threatForm, setThreatForm] = useState(emptyCatalogForm);
  const [vulnForm, setVulnForm] = useState(emptyCatalogForm);

  const activeClientId = clientFilter === "" ? undefined : clientFilter;
  const role = getStoredUser()?.role;
  const isAdmin = role === "admin" || role === "super_admin";

  const clientQuery = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  const clients = clientQuery.isSuccess ? clientQuery.data : [];
  const selectedClient = clients.find(client => client.id === activeClientId);
  const assets = useQuery({ queryKey: QK.riskAssets(activeClientId), queryFn: () => getRiskAssets(activeClientId) });
  const mapQuery = useQuery({ queryKey: QK.riskHeatmap(activeClientId), queryFn: () => getRiskHeatmap(activeClientId) });
  const heatmap = mapQuery.isSuccess ? mapQuery.data : [];
  const { data: hostScores = [] } = useQuery({
    queryKey: QK.hostScores(activeClientId),
    queryFn: () => getHostScores(activeClientId as number),
    enabled: activeClientId !== undefined && TELEMETRIA,
  });
  const { data: threats = [] } = useQuery({ queryKey: QK.riskThreats(), queryFn: getRiskThreats });
  const { data: vulnerabilities = [] } = useQuery({ queryKey: QK.riskVulnerabilities(), queryFn: getRiskVulnerabilities });

  const invalidateRisks = () => {
    queryClient.invalidateQueries({ queryKey: QK.riskHeatmap(activeClientId) });
    queryClient.invalidateQueries({ queryKey: QK.risks(activeClientId) });
  };

  const moveFactors = useMutation({
    mutationFn: ({ id, likelihood, impact }: { id: number; likelihood: number; impact: number }) => updateRiskFactors(id, likelihood, impact),
    onSuccess: () => invalidateRisks(),
    onError: (error) => notifyError("No se pudo mover el riesgo", errorText(error)),
  });

  const saveThreat = useMutation({
    mutationFn: () => createRiskThreat(threatForm),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: QK.riskThreats() }); setThreatForm(emptyCatalogForm); notifySuccess("Amenaza agregada al catálogo"); },
    onError: (error) => notifyError("No se pudo agregar la amenaza", errorText(error)),
  });

  const saveVulnerability = useMutation({
    mutationFn: () => createRiskVulnerability(vulnForm),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: QK.riskVulnerabilities() }); setVulnForm(emptyCatalogForm); notifySuccess("Vulnerabilidad agregada al catálogo"); },
    onError: (error) => notifyError("No se pudo agregar la vulnerabilidad", errorText(error)),
  });

  const submitThreat = (event: FormEvent) => { event.preventDefault(); if (threatForm.code && threatForm.name && threatForm.category) saveThreat.mutate(); };
  const submitVulnerability = (event: FormEvent) => { event.preventDefault(); if (vulnForm.code && vulnForm.name && vulnForm.category) saveVulnerability.mutate(); };

  const totalRisks = heatmap.reduce((sum, cell) => sum + (cell.risks?.length ?? 0), 0);

  const risksOf = (assetId: number) =>
    heatmap.reduce((sum, cell) => sum + cell.risks.filter((risk) => risk.asset_id === assetId).length, 0);
  const clientName = (id: number) => clients.find((client) => client.id === id)?.company_name ?? `Cliente #${id}`;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Gestión de riesgos</h2>
        </div>
        <div className="panel-actions">
          <Button variant="secondary" onClick={() => setDialog("asset")}><Plus size={18} aria-hidden="true" />Registrar activo</Button>
          <Button onClick={() => setDialog("risk")}><Plus size={18} aria-hidden="true" />Registrar riesgo</Button>
        </div>
      </div>

      <div className="filter-bar">
        <label className="form-field">
          <span className="form-label">Ver riesgos de</span>
          <select className="input" value={clientFilter} onChange={(e) => setClientFilter(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Todos los clientes</option>
            {activeClientId !== undefined && !selectedClient && <option value={activeClientId}>Cliente no disponible</option>}
            {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
          </select>
        </label>
      </div>

      {clientQuery.isError ? (
        <div className="state-panel stack-row" role="alert">
          No se pudieron cargar los clientes.
          <Button variant="secondary" onClick={() => void clientQuery.refetch()}>Reintentar</Button>
        </div>
      ) : selectedClient ? (
        <RiskThreshold client={selectedClient} heatmap={mapQuery.isSuccess ? heatmap : undefined} />
      ) : clients.length > 0 && (
        <p className="muted-small m-0">Selecciona un cliente para consultar su umbral de aceptación del riesgo residual.</p>
      )}

      <article className="panel">
        <header className="form-card__head">
          <h3>Mapa de calor del riesgo inherente</h3>
          {mapQuery.isSuccess && <p>{totalRisks === 0 ? "Aún no hay riesgos registrados para esta vista." : `${totalRisks} riesgo${totalRisks === 1 ? "" : "s"}. Cambia probabilidad o impacto desde cada tarjeta para moverlo.`}</p>}
        </header>
        {mapQuery.isPending ? <p className="muted-small" role="status">Cargando el mapa…</p> : mapQuery.isError ? (
          <div className="stack-row" role="alert">
            No se pudieron cargar los riesgos del mapa ni sus puntajes residuales.
            <Button variant="secondary" onClick={() => void mapQuery.refetch()}>Reintentar</Button>
          </div>
        ) : (
          <div className="heatmap" tabIndex={0} role="table" aria-label="Riesgos por probabilidad e impacto">
            <span className="heatmap__axis heatmap__axis--y" aria-hidden="true">Probabilidad</span>
            <div className="heatmap__grid" role="rowgroup">
              {LEVELS.slice().reverse().map((likelihood) => (
                <div className="heatmap__row" role="row" key={likelihood}>
                  <span className="heatmap__tick" role="rowheader">{likelihood}</span>
                  {LEVELS.map((impact) => {
                    const cell = heatmap.find((c) => c.likelihood === likelihood && c.impact === impact);
                    const risks = cell?.risks ?? [];
                    const score = likelihood * impact;
                    const tone = riskTone(score);
                    return (
                      <div key={impact} role="cell" className={`heatmap__cell sev-${tone}${risks.length ? " has-risks" : ""}`} aria-label={`Probabilidad ${likelihood}, impacto ${impact}: ${SEVERITY_LABEL[tone]}, ${risks.length} riesgos`}>
                        <span className="heatmap__score">{score}</span>
                        {risks.map((risk: RiskItem) => (
                          <div key={risk.id} className="heatmap__risk">
                            <span className="heatmap__risk-title">{risk.title}</span>
                            <div className="heatmap__risk-factors">
                              <select aria-label={`Probabilidad de ${risk.title}`} className="input input--xs" value={risk.likelihood}
                                onChange={(e) => moveFactors.mutate({ id: risk.id, likelihood: Number(e.target.value), impact: risk.impact })}>
                                {LEVELS.map((v) => <option key={v} value={v}>P{v}</option>)}
                              </select>
                              <select aria-label={`Impacto de ${risk.title}`} className="input input--xs" value={risk.impact}
                                onChange={(e) => moveFactors.mutate({ id: risk.id, likelihood: risk.likelihood, impact: Number(e.target.value) })}>
                                {LEVELS.map((v) => <option key={v} value={v}>I{v}</option>)}
                              </select>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ))}
              <div className="heatmap__row heatmap__row--ticks" aria-hidden="true">
                <span className="heatmap__tick" />
                {LEVELS.map((impact) => <span key={impact} className="heatmap__tick">{impact}</span>)}
              </div>
            </div>
            <span className="heatmap__axis heatmap__axis--x" aria-hidden="true">Impacto</span>
          </div>
        )}
      </article>

      {selectedClient ? <RiskTreatment clientId={selectedClient.id} isAdmin={isAdmin} /> : null}

      <article className="panel">
        <header className="form-card__head">
          <h3>Activos</h3>
        </header>
        {assets.isPending ? <p className="muted-small" role="status">Cargando activos…</p> : assets.isError ? (
          <div className="stack-row" role="alert">
            No se pudieron cargar los activos.
            <Button variant="secondary" onClick={() => void assets.refetch()}>Reintentar</Button>
          </div>
        ) : <AssetList assets={assets.data} clientName={clientName} risksOf={mapQuery.isSuccess ? risksOf : undefined} onEdit={setDialog} />}
      </article>

      {activeClientId !== undefined && hostScores.length > 0 && (
        <article className="panel" style={{ overflowX: "auto" }}>
          <header className="form-card__head">
            <h3>Prioridad de hosts</h3>
            <p>Combina la reputación externa (AbuseIPDB, VirusTotal, GreyNoise) con la frecuencia y severidad de las alertas internas.</p>
          </header>
          <div className="table-like">
            <div className="table-row table-head" style={{ gridTemplateColumns: "1.3fr 1fr 1fr 1fr 1fr" }}>
              <span>IP</span><span>Alertas internas</span><span>Puntaje interno</span><span>Puntaje externo</span><span>Puntaje combinado</span>
            </div>
            {hostScores.map((host: HostScore) => (
              <div className="table-row" key={host.ip_address} style={{ gridTemplateColumns: "1.3fr 1fr 1fr 1fr 1fr" }}>
                <span style={{ fontWeight: 600 }}>{host.ip_address}</span>
                <span>{host.internal_alert_count}</span>
                <span>{host.internal_score}</span>
                <span>{host.external_score}</span>
                <span><SeverityBadge tone={riskTone(host.composite_score / 4)}>{host.composite_score}</SeverityBadge></span>
              </div>
            ))}
          </div>
        </article>
      )}

      <details className="panel">
        <summary className="cursor-pointer font-semibold">Catálogos de amenazas y vulnerabilidades</summary>
        <div className="risk-forms mt-4">
        {([
          { title: "Catálogo de amenazas", items: threats, form: threatForm, setForm: setThreatForm, submit: submitThreat, pending: saveThreat.isPending, cta: "Agregar amenaza", codeHint: "T-DEL-06" },
          { title: "Catálogo de vulnerabilidades", items: vulnerabilities, form: vulnForm, setForm: setVulnForm, submit: submitVulnerability, pending: saveVulnerability.isPending, cta: "Agregar vulnerabilidad", codeHint: "V-TEC-04" },
        ] as const).map((c) => (
          <article className="panel form-card" key={c.title}>
            <header className="form-card__head">
              <h3>{c.title}</h3>
              <p>{c.items.length} en el catálogo. Los globales vienen con la plataforma.</p>
            </header>
            <form onSubmit={c.submit} className="form-grid form-grid--catalog">
              <label className="form-field">
                <span className="form-label">Código</span>
                <input className="input" placeholder={c.codeHint} value={c.form.code} onChange={(e) => c.setForm({ ...c.form, code: e.target.value })} />
              </label>
              <label className="form-field">
                <span className="form-label">Nombre</span>
                <input className="input" value={c.form.name} onChange={(e) => c.setForm({ ...c.form, name: e.target.value })} />
              </label>
              <label className="form-field">
                <span className="form-label">Categoría</span>
                <input className="input" value={c.form.category} onChange={(e) => c.setForm({ ...c.form, category: e.target.value })} />
              </label>
              <button className="button button-secondary" disabled={!c.form.code || !c.form.name || !c.form.category} aria-busy={c.pending}>{c.cta}</button>
            </form>
            <ul className="catalog-list">
              {c.items.map((item: RiskCatalogItem) => (
                <li key={item.id}>
                  <span className="chip__code">{item.code}</span>
                  <span>{item.name}</span>
                  {item.is_global ? <span className="catalog-list__tag">Global</span> : null}
                </li>
              ))}
            </ul>
          </article>
        ))}
        </div>
      </details>

      {dialog === "risk" ? (
        <RiskDialog clients={clients} clientId={activeClientId} threats={threats} vulnerabilities={vulnerabilities} onClose={() => setDialog(null)} />
      ) : dialog ? (
        <AssetDialog asset={dialog === "asset" ? undefined : dialog} clients={clients} clientId={activeClientId} onClose={() => setDialog(null)} />
      ) : null}
    </section>
  );
}
