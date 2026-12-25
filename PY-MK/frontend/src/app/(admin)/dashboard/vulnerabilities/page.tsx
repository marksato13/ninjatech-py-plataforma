"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bug, Building2, ShieldCheck } from "lucide-react";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { GraficoBarras } from "@/components/ui/grafico-barras";
import { DeviceCveEntry, getClients, getDeviceCves } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { getSeverityLabel } from "@/lib/labels";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { cveTone, epssTone } from "@/components/ui/severity";
import { LoadingState } from "@/components/ui/query-state";

const COLUMNAS = "!grid-cols-[150px_minmax(0,1fr)_60px_110px_100px]";
const SEVERIDADES = ["critical", "high", "medium", "low", "unknown"];

export default function VulnerabilitiesPage() {
  const [clientId, setClientId] = useState<number | "">("");
  const { data: clients = [] } = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  const activeClientId = clientId === "" ? undefined : clientId;

  const { data: devices = [], isLoading, isError } = useQuery({
    queryKey: QK.deviceCves(activeClientId),
    queryFn: () => getDeviceCves(activeClientId as number),
    enabled: activeClientId !== undefined,
  });

  const cves = devices.flatMap((d) => d.cves);
  const porSeveridad = SEVERIDADES.map((s) => ({
    nombre: getSeverityLabel(s),
    valor: cves.filter((c) => (SEVERIDADES.includes(c.severity) ? c.severity : "unknown") === s).length,
  }));

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Inventario de vulnerabilidades</h2>
        </div>
      </div>

      <article className="panel filters-panel">
        <div className="filters-grid" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)", marginBottom: 0 }}>
          <label className="form-field">
            <span className="form-label">Cliente</span>
            <select
              className="input"
              value={clientId}
              onChange={(e) => setClientId(e.target.value ? Number(e.target.value) : "")}
            >
              <option value="">Elige un cliente</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
            </select>
          </label>
          <p className="muted-small" style={{ margin: 0, alignSelf: "center" }}>
            Cruza la marca y el modelo de cada equipo con CVE conocidas (CIRCL) y las ordena por EPSS, la
            probabilidad real de explotación (FIRST.org), no solo por la severidad CVSS.
          </p>
        </div>
      </article>

      {!activeClientId && (
        clients.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="Todavía no hay clientes"
            description="El inventario se arma con los equipos de cada cliente. Registra uno y sus equipos para empezar."
          />
        ) : (
          <EmptyState
            icon={Bug}
            title="Elige un cliente"
            description="Verás sus equipos con las vulnerabilidades conocidas, de la más probable de explotar a la menos."
          />
        )
      )}
      {isLoading && <LoadingState>Cargando vulnerabilidades…</LoadingState>}
      {activeClientId && isError && (
        <p className="state-panel state-error" role="alert">No se pudo consultar el inventario. Esto no significa que no haya vulnerabilidades: recarga la página.</p>
      )}
      {activeClientId && !isLoading && !isError && devices.length === 0 && (
        <EmptyState
          icon={ShieldCheck}
          title="Sin coincidencias"
          description="Ningún equipo con marca y modelo registrados coincide con CVE publicadas. No descarta vulnerabilidades: revisa que los equipos estén cargados y bien escritos."
        />
      )}

      {porSeveridad.some((d) => d.valor > 0) && (
        <GraficoBarras forma="filas" titulo="CVE por severidad" descripcion="Coincidencias por equipo: una misma CVE cuenta en cada equipo que la tiene" unidad="CVE" datos={porSeveridad} />
      )}

      {devices.length > 0 && (
        <Card>
          <Accordion type="multiple" defaultValue={[String(devices[0].device_id)]}>
            {devices.map((device: DeviceCveEntry) => (
              <AccordionItem value={String(device.device_id)} key={device.device_id}>
                <AccordionTrigger>
                  <span>
                    {device.hostname} <span className="text-muted-foreground">({device.vendor} {device.model})</span>
                  </span>
                  <span className="ml-auto text-muted-foreground">{device.fuente_disponible ? `${device.cves.length} CVE` : "Sin respuesta"}</span>
                </AccordionTrigger>
                <AccordionContent>
                  {device.fuente_disponible ? (
                    <div className="table-like">
                      <div className={`table-row table-head ${COLUMNAS} max-[900px]:!hidden`}>
                        <span>CVE</span><span>Descripción</span><span>CVSS</span><span>Severidad</span><span title="Probabilidad de explotación en 30 días (FIRST.org)">EPSS</span>
                      </div>
                      {device.cves.map((cve) => (
                        <div className={`table-row items-center ${COLUMNAS} max-[900px]:!grid-cols-1`} key={cve.cve_id}>
                          <span style={{ fontWeight: 600 }}>{cve.cve_id}</span>
                          <span className="muted-small">{cve.description}</span>
                          <span><span className="min-[901px]:hidden">CVSS </span>{cve.cvss_score.toFixed(1)}</span>
                          <span><SeverityBadge tone={cveTone(cve.severity)}>{getSeverityLabel(cve.severity)}</SeverityBadge></span>
                          <span><span className="min-[901px]:hidden">EPSS </span><SeverityBadge tone={epssTone(cve.epss_score)}>{(cve.epss_score * 100).toFixed(2)} %</SeverityBadge></span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="state-panel" role="status">CIRCL no respondió para este modelo. No se sabe si tiene vulnerabilidades: vuelve a consultarlo más tarde.</p>
                  )}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Card>
      )}
    </section>
  );
}
