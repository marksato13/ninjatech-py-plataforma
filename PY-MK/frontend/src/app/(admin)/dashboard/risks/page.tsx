"use client";

import { type FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  HostScore,
  RiskAsset,
  RiskCatalogItem,
  createRiskThreat,
  createRiskVulnerability,
  getClients,
  getHostScores,
  getRiskAssets,
  getRiskThreats,
  getRiskVulnerabilities,
  getRisks,
  updateRiskFactors,
} from "@/lib/api";
import { capsulaActiva } from "@/lib/capsulas";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { Plus, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { riskTone, SEVERITY_LABEL } from "@/components/ui/severity";
import { getStoredUser } from "@/lib/auth";
import { AssetDialog } from "./asset-dialog";
import { AssetList } from "./asset-list";
import { RiskDialog } from "./risk-dialog";
import { FILTROS } from "./riesgos";
import { RiskList } from "./risk-list";
import { RiskThreshold } from "./risk-threshold";

// Las consolas (integrations) y la puntuacion por host son de la capsula de
// telemetria. Apagada, sus rutas no existen en el backend: no se consultan ni se
// muestra lo que depende de ellas.
const TELEMETRIA = capsulaActiva("telemetria");

const VISTAS = [["", "Registro"], ["mapa", "Mapa"], ["activos", "Activos"], ["catalogos", "Catálogos"]] as const;

const LEVELS = [1, 2, 3, 4, 5];

const emptyCatalogForm = { code: "", name: "", category: "" };

function errorText(error: unknown) {
  return error instanceof Error ? error.message : undefined;
}

export default function RisksPage() {
  return <Suspense fallback={<LoadingState>Cargando riesgos…</LoadingState>}><Risks /></Suspense>;
}

function Risks() {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<"asset" | "risk" | RiskAsset | null>(null);
  const [threatForm, setThreatForm] = useState(emptyCatalogForm);
  const [vulnForm, setVulnForm] = useState(emptyCatalogForm);

  // Vista, filtros y riesgo abierto van en la dirección: se conservan al volver y se pueden enlazar.
  const vista = VISTAS.find(([clave]) => clave === params.get("vista"))?.[0] ?? "";
  const filtro = FILTROS.find(([clave]) => clave === params.get("ver"))?.[0] ?? "abiertos";
  const abierto = Number(params.get("riesgo")) || null;
  const activeClientId = Number(params.get("cliente")) || undefined;
  function ir(cambios: Record<string, string | number | null>) {
    const siguiente = new URLSearchParams(params.toString());
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) siguiente.set(clave, String(valor));
      else siguiente.delete(clave);
    }
    router.replace(`/dashboard/risks${siguiente.size ? `?${siguiente}` : ""}`, { scroll: false });
  }
  const role = getStoredUser()?.role;
  const isAdmin = role === "admin" || role === "super_admin";

  const clientQuery = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  const clients = clientQuery.isSuccess ? clientQuery.data : [];
  const selectedClient = clients.find(client => client.id === activeClientId);
  const assets = useQuery({ queryKey: QK.riskAssets(activeClientId), queryFn: () => getRiskAssets(activeClientId), enabled: vista === "activos" });
  const risksQuery = useQuery({ queryKey: QK.risks(), queryFn: () => getRisks() });
  const risks = (risksQuery.data ?? []).filter((risk) => activeClientId === undefined || risk.client_id === activeClientId);
  const { data: hostScores = [] } = useQuery({
    queryKey: QK.hostScores(activeClientId),
    queryFn: () => getHostScores(activeClientId as number),
    enabled: vista === "activos" && activeClientId !== undefined && TELEMETRIA,
  });
  const { data: threats = [] } = useQuery({ queryKey: QK.riskThreats(), queryFn: getRiskThreats });
  const { data: vulnerabilities = [] } = useQuery({ queryKey: QK.riskVulnerabilities(), queryFn: getRiskVulnerabilities });

  const moveFactors = useMutation({
    mutationFn: ({ id, likelihood, impact }: { id: number; likelihood: number; impact: number }) => updateRiskFactors(id, likelihood, impact),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: QK.risks() }),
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

  const risksOf = (assetId: number) => risks.filter((risk) => risk.asset_id === assetId).length;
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

      <div className="stack-row items-end">
        <div className="subtab-list" role="group" aria-label="Vistas de riesgos">
          {VISTAS.map(([clave, titulo]) => (
            <button type="button" key={titulo} className="subtab" aria-pressed={vista === clave}
              onClick={() => ir({ vista: clave, riesgo: null })}>{titulo}</button>
          ))}
        </div>
        {vista !== "catalogos" ? (
          <label className="form-field">
            <span className="form-label">Cliente</span>
            <select className="input" value={activeClientId ?? ""} onChange={(e) => ir({ cliente: e.target.value, riesgo: null })}>
              <option value="">Todos los clientes</option>
              {activeClientId !== undefined && !selectedClient && <option value={activeClientId}>Cliente no disponible</option>}
              {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
            </select>
          </label>
        ) : null}
      </div>

      {clientQuery.isError ? <ErrorState onRetry={() => void clientQuery.refetch()}>No se pudieron cargar los clientes.</ErrorState> : null}

      {vista === "" || vista === "mapa" ? (
        risksQuery.isPending ? <LoadingState>Cargando riesgos…</LoadingState>
          : risksQuery.isError ? <ErrorState onRetry={() => void risksQuery.refetch()}>No se pudieron cargar los riesgos.</ErrorState> : null
      ) : null}

      {vista === "" && risksQuery.isSuccess ? (
        risks.length === 0 ? (
          <EmptyState icon={ShieldAlert} title="Aún no hay riesgos"
            description={activeClientId === undefined ? "Registra primero un activo y después lo que le puede pasar." : "Este cliente todavía no tiene riesgos registrados."} />
        ) : (
          <RiskList risks={risks} filtro={filtro} abierto={abierto} isAdmin={isAdmin} clientName={clientName}
            onFiltro={(clave) => ir({ ver: clave === "abiertos" ? null : clave, riesgo: null })} onAbrir={(id) => ir({ riesgo: id })} />
        )
      ) : null}

      {vista !== "" ? null : selectedClient ? (
        <RiskThreshold client={selectedClient} risks={risksQuery.isSuccess ? risks : undefined} />
      ) : clients.length > 0 && (
        <p className="muted-small m-0">Selecciona un cliente para consultar su umbral de aceptación del riesgo residual.</p>
      )}

      {vista === "mapa" && risksQuery.isSuccess ? (
      <article className="panel">
        <header className="form-card__head">
          <h3>Mapa de calor del riesgo inherente</h3>
          <p>{risks.length === 0 ? "Aún no hay riesgos registrados para esta vista." : `${risks.length} riesgo${risks.length === 1 ? "" : "s"}. Cambia probabilidad o impacto desde cada tarjeta para moverlo.`}</p>
        </header>
          <div className="heatmap" tabIndex={0} role="table" aria-label="Riesgos por probabilidad e impacto">
            <span className="heatmap__axis heatmap__axis--y" aria-hidden="true">Probabilidad</span>
            <div className="heatmap__grid" role="rowgroup">
              {LEVELS.slice().reverse().map((likelihood) => (
                <div className="heatmap__row" role="row" key={likelihood}>
                  <span className="heatmap__tick" role="rowheader">{likelihood}</span>
                  {LEVELS.map((impact) => {
                    const cell = risks.filter((risk) => risk.likelihood === likelihood && risk.impact === impact);
                    const score = likelihood * impact;
                    const tone = riskTone(score);
                    return (
                      <div key={impact} role="cell" className={`heatmap__cell sev-${tone}${cell.length ? " has-risks" : ""}`} aria-label={`Probabilidad ${likelihood}, impacto ${impact}: ${SEVERITY_LABEL[tone]}, ${cell.length} riesgos`}>
                        <span className="heatmap__score">{score}</span>
                        {cell.map((risk) => (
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
      </article>
      ) : null}

      {vista === "activos" ? (
      <article className="panel">
        <header className="form-card__head">
          <h3>Activos</h3>
        </header>
        {assets.isPending ? <p className="muted-small" role="status">Cargando activos…</p> : assets.isError ? (
          <div className="stack-row" role="alert">
            No se pudieron cargar los activos.
            <Button variant="secondary" onClick={() => void assets.refetch()}>Reintentar</Button>
          </div>
        ) : <AssetList assets={assets.data} clientName={clientName} risksOf={risksQuery.isSuccess ? risksOf : undefined} onEdit={setDialog} />}
      </article>
      ) : null}

      {vista === "activos" && activeClientId !== undefined && hostScores.length > 0 && (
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

      {vista === "catalogos" ? (
        <div className="risk-forms">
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
      ) : null}

      {dialog === "risk" ? (
        <RiskDialog clients={clients} clientId={activeClientId} threats={threats} vulnerabilities={vulnerabilities} onClose={() => setDialog(null)} />
      ) : dialog ? (
        <AssetDialog asset={dialog === "asset" ? undefined : dialog} clients={clients} clientId={activeClientId} onClose={() => setDialog(null)} />
      ) : null}
    </section>
  );
}
