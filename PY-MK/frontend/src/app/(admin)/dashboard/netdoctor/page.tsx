"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GuidedTree, NetdoctorIssue, getGuidedTree, getNetdoctorIssues } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { getSeverityLabel } from "@/lib/labels";

const VENDORS = [
  { value: "cisco_ios", label: "Cisco IOS" },
  { value: "mikrotik", label: "MikroTik" },
  { value: "huawei", label: "Huawei" },
  { value: "ubiquiti", label: "Ubiquiti" },
];

const SEVERITY_TONE = new Set(["critical", "high", "medium", "low"]);

function IssueCard({ issue, vendor }: { issue: NetdoctorIssue; vendor: string }) {
  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{issue.category} · {issue.code}</p>
          <h3>{issue.title}</h3>
        </div>
        <span className={`sev-badge sev-${SEVERITY_TONE.has(issue.severity) ? issue.severity : "none"}`}>{getSeverityLabel(issue.severity)}</span>
      </div>
      <p style={{ fontSize: "0.85rem" }}><strong>Síntomas:</strong> {issue.symptoms}</p>
      <p style={{ fontSize: "0.85rem" }}><strong>Causas probables:</strong> {issue.probable_causes}</p>
      <p style={{ fontSize: "0.85rem" }}>
        <strong>Comando de diagnóstico ({VENDORS.find((v) => v.value === vendor)?.label ?? vendor}):</strong>{" "}
        <code>{issue.diagnostic_commands[vendor] ?? "No disponible para este vendor"}</code>
      </p>
      <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}><strong>Remediación:</strong> {issue.remediation}</p>
    </article>
  );
}

function GuidedWizard({ tree, vendor }: { tree: GuidedTree; vendor: string }) {
  const [nodeId, setNodeId] = useState("start");
  const [history, setHistory] = useState<string[]>([]);
  const { data: issues = [], isLoading } = useQuery({ queryKey: QK.netdoctorIssues(), queryFn: () => getNetdoctorIssues() });
  const node = tree[nodeId];
  const matchedIssue = node?.issue_code ? issues.find((i) => i.code === node.issue_code) : undefined;

  function choose(next: string) {
    setHistory((h) => [...h, nodeId]);
    setNodeId(next);
  }
  function restart() {
    setHistory([]);
    setNodeId("start");
  }
  function back() {
    const prev = history[history.length - 1];
    if (prev) {
      setHistory((h) => h.slice(0, -1));
      setNodeId(prev);
    }
  }

  if (!node) return null;

  return (
    <div className="panel">
      <p className="eyebrow">Modo guiado</p>
      {node.question && (
        <>
          <h3>{node.question}</h3>
          <div className="hero-actions">
            {node.options?.map((option) => (
              <button key={option.label} type="button" className="button button-secondary" onClick={() => choose(option.next)}>
                {option.label}
              </button>
            ))}
          </div>
        </>
      )}
      {matchedIssue && <IssueCard issue={matchedIssue} vendor={vendor} />}
      {node.issue_code && !matchedIssue && (
        <p className="state-panel" role="status">
          {isLoading ? "Cargando el diagnóstico…" : `La falla ${node.issue_code} no está en el catálogo. Pide al administrador que lo cargue.`}
        </p>
      )}
      <div className="hero-actions" style={{ marginTop: 12 }}>
        {history.length > 0 && <button type="button" className="button button-ghost" onClick={back}>← Atrás</button>}
        <button type="button" className="button button-ghost" onClick={restart}>Reiniciar</button>
      </div>
    </div>
  );
}

export default function NetdoctorPage() {
  const [mode, setMode] = useState<"catalog" | "guided">("guided");
  const [vendor, setVendor] = useState("cisco_ios");
  const [category, setCategory] = useState("");

  const { data: issues = [], isLoading, isError } = useQuery({ queryKey: QK.netdoctorIssues(category), queryFn: () => getNetdoctorIssues({ category: category || undefined }) });
  const { data: tree, isError: errorArbol } = useQuery({ queryKey: QK.netdoctorTree(), queryFn: getGuidedTree });
  const categories = useMemo(() => Array.from(new Set(issues.map((i) => i.category))).sort(), [issues]);

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>NetDoctor</h2>
        </div>
        <div className="tab-list" role="tablist" aria-label="Modo">
          <button type="button" role="tab" aria-selected={mode === "guided"} className={`tab ${mode === "guided" ? "tab-active" : ""}`} onClick={() => setMode("guided")}>Diagnóstico guiado</button>
          <button type="button" role="tab" aria-selected={mode === "catalog"} className={`tab ${mode === "catalog" ? "tab-active" : ""}`} onClick={() => setMode("catalog")}>Catálogo de fallas</button>
        </div>
      </div>

      <article className="panel filters-panel">
        <div className={`filters-grid !grid-cols-1 items-center !mb-0 ${mode === "catalog"
          ? "lg:!grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)]"
          : "lg:!grid-cols-[minmax(0,1fr)_minmax(0,3fr)]"}`}>
          <select aria-label="Marca del equipo" value={vendor} onChange={(e) => setVendor(e.target.value)}>
            {VENDORS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
          </select>
          {mode === "catalog" && (
            <select aria-label="Categoría" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas las categorías</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          <p className="muted-small" style={{ margin: 0, alignSelf: "center" }}>
            No se conecta a los equipos: muestra el comando para que lo ejecutes tú. La conexión directa necesita
            credenciales cifradas y autorización escrita del cliente.
          </p>
        </div>
      </article>

      {(isError || errorArbol) && (
        <p className="state-panel state-error" role="alert">No se pudo cargar NetDoctor. Revisa tu conexión y recarga la página.</p>
      )}
      {mode === "catalog" && !isError && issues.length === 0 && (
        <p className="state-panel" role="status">{isLoading ? "Cargando el catálogo…" : "El catálogo de fallas está vacío. Pide al administrador que lo cargue."}</p>
      )}

      {mode === "guided" && tree && <GuidedWizard tree={tree} vendor={vendor} />}

      {mode === "catalog" && (
        <>
          {issues.map((issue) => <IssueCard key={issue.code} issue={issue} vendor={vendor} />)}
        </>
      )}
    </section>
  );
}
