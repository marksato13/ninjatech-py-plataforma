"use client";

import { useEffect, useRef } from "react";

import { fechaCorta } from "@/components/ninja-dev/etiquetas";
import { score } from "@/components/dashboard/inicio/gestion";
import { Button } from "@/components/ui/button";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { riskTone, SEVERITY_LABEL } from "@/components/ui/severity";
import type { RiskItem } from "@/lib/api";

import { enFiltro, FILTROS, ordenados, type Filtro } from "./riesgos";
import { RiskTreatment, STATUS_LABEL, TREATMENT_LABEL } from "./risk-treatment";
import styles from "./risks.module.css";

type Props = {
  risks: RiskItem[];
  filtro: Filtro;
  abierto: number | null;
  isAdmin: boolean;
  clientName: (id: number) => string;
  onFiltro: (filtro: Filtro) => void;
  onAbrir: (id: number | null) => void;
};

export function RiskList({ risks, filtro, abierto, isAdmin, clientName, onFiltro, onAbrir }: Props) {
  // Quien llega con el enlace de un riesgo lo encuentra a la vista; abrirlo desde la lista no mueve la página.
  const enlazado = useRef<HTMLDivElement>(null);
  useEffect(() => enlazado.current?.scrollIntoView({ block: "start" }), []);

  // El riesgo abierto no desaparece al cambiarle el estado o al llegar con su enlace.
  const visibles = ordenados(risks.filter((risk) => enFiltro(risk, filtro) || risk.id === abierto));
  return (
    <>
      <div className={styles.filtros} role="group" aria-label="Filtrar riesgos">
        {FILTROS.map(([clave, titulo]) => {
          const cuantos = risks.filter((risk) => enFiltro(risk, clave)).length;
          return (
            <button type="button" key={clave} className="metric-card panel" aria-pressed={filtro === clave} onClick={() => onFiltro(clave)}>
              <span>{titulo}</span>
              <strong data-alerta={cuantos > 0 && (clave === "altos" || clave === "revision") ? "" : undefined}>{cuantos}</strong>
            </button>
          );
        })}
      </div>

      {visibles.length === 0 ? <p className="empty-state" role="status">Ningún riesgo con estos filtros.</p> : (
        <div className="table-like">
          <div className={`table-row table-head ${styles.fila} ${styles.cabecera}`}>
            <span>Riesgo</span><span>Nivel</span><span>Tratamiento</span><span>Estado</span><span>Detalle</span>
          </div>
          {visibles.map((risk) => {
            const nivel = riskTone(score(risk));
            const ver = risk.id === abierto;
            return (
              <div key={risk.id} ref={ver ? enlazado : undefined} className={styles.item}>
                <div className={`table-row ${styles.fila}`}>
                  <span className={styles.riesgo}>
                    <strong>{risk.title}</strong>
                    <span className="muted-small">{clientName(risk.client_id)}</span>
                    {risk.review_overdue ? <span className={styles.aviso}>Revisión vencida el {fechaCorta(risk.review_date)}</span> : null}
                    {risk.inconsistencies.map((aviso) => <span key={aviso} className={styles.aviso}>{aviso}</span>)}
                  </span>
                  <span className={styles.nivel}>
                    <SeverityBadge tone={nivel}>{SEVERITY_LABEL[nivel]} {score(risk)}</SeverityBadge>
                    {risk.residual_score != null ? <span className="muted-small">Inherente {risk.inherent_score}</span> : null}
                  </span>
                  <span className={styles.tratamiento}>{risk.treatment ? TREATMENT_LABEL[risk.treatment] ?? risk.treatment : "Sin decidir"}</span>
                  <span className={styles.estado}>{STATUS_LABEL[risk.status] ?? risk.status}</span>
                  <span className={styles.accion}>
                    <Button variant="secondary" className="button-sm" aria-expanded={ver} aria-label={`${ver ? "Ocultar" : "Abrir"} ${risk.title}`}
                      onClick={() => onAbrir(ver ? null : risk.id)}>{ver ? "Ocultar" : "Abrir"}</Button>
                  </span>
                </div>
                {ver ? <RiskTreatment key={risk.id} risk={risk} isAdmin={isAdmin} /> : null}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
