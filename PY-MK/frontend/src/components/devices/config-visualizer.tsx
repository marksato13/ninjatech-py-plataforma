"use client";

import { useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { createConnection, deduceConnections, saveDeviceConfig, type CandidateConnection, type DeviceItem } from "@/lib/api";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/alerts";
import { SUPPORTED_COMMANDS, type ParseResult } from "@/lib/config-parser";
import { downloadTopologyDrawio, downloadTopologyPdf, downloadTopologyPng, downloadTopologySvg } from "@/lib/topology-export";
import { CargaConfiguracion } from "./carga-config";
import { ConexionesDeducidas } from "./conexiones-deducidas";
import { leerConfiguracion } from "./lectura-config";
import { ResultadoConfiguracion } from "./resultado-config";
import s from "./config.module.css";

type Props = { devices: DeviceItem[]; clientId?: number };

const FORMATOS = { svg: downloadTopologySvg, png: downloadTopologyPng, pdf: downloadTopologyPdf, drawio: downloadTopologyDrawio } as const;
const motivo = (err: unknown) => (err instanceof Error ? err.message : undefined);

/**
 * Visor de la configuración de un equipo. El archivo se lee en el navegador; su contenido no
 * se registra en la consola ni se envía a ningún sitio salvo que se pida guardarlo.
 */
export function ConfigVisualizer({ devices, clientId }: Props) {
  const [deviceId, setDeviceId] = useState("");
  const [fileName, setFileName] = useState("");
  const [rawText, setRawText] = useState<string | null>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wantsToSaveRaw, setWantsToSaveRaw] = useState(false);
  const [candidates, setCandidates] = useState<CandidateConnection[] | null>(null);
  const [selectedCandidates, setSelectedCandidates] = useState<Set<number>>(new Set());
  const [deducing, setDeducing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  // La última lectura gana: si se elige otro archivo mientras se lee el anterior, este se descarta.
  const lecturaActual = useRef(0);

  async function handleFile(file: File) {
    const turno = ++lecturaActual.current;
    setFileName(file.name);
    setResult(null);
    setRawText(null);
    setRejected(null);
    setCandidates(null);
    setSelectedCandidates(new Set());
    const lectura = await leerConfiguracion(file);
    if (turno !== lecturaActual.current) return;
    if (lectura.estado === "rechazado") setRejected(lectura.motivo);
    else { setRawText(lectura.texto); setResult(lectura.resultado); }
  }

  async function handleDeduce() {
    if (!result || !deviceId) return;
    setDeducing(true);
    try {
      const found = await deduceConnections(Number(deviceId), {
        interfaces: result.interfaces.map((i) => ({ name: i.name, ip_address: i.ipAddress, subnet_mask: i.subnetMask })),
        static_routes: result.staticRoutes.map((r) => ({ destination: r.destination, mask: r.mask, next_hop: r.nextHop })),
      });
      setCandidates(found);
      setSelectedCandidates(new Set(found.map((c) => c.target_device_id)));
      if (found.length === 0) notifyWarning("No se dedujeron conexiones", "No hay coincidencias de subred o next-hop con otros dispositivos del cliente.");
    } catch (err) {
      notifyError("No se pudo deducir la topología", motivo(err));
    } finally {
      setDeducing(false);
    }
  }

  function toggleCandidate(targetId: number) {
    setSelectedCandidates((old) => {
      const next = new Set(old);
      if (next.has(targetId)) next.delete(targetId); else next.add(targetId);
      return next;
    });
  }

  async function handleApply() {
    if (!candidates || !deviceId) return;
    setApplying(true);
    let created = 0;
    let failed = 0;
    try {
      for (const candidate of candidates) {
        if (!selectedCandidates.has(candidate.target_device_id)) continue;
        try {
          await createConnection({ source_device_id: Number(deviceId), target_device_id: candidate.target_device_id, link_type: candidate.link_type_guess });
          created += 1;
        } catch {
          failed += 1;
        }
      }
      if (created) notifySuccess(`${created} conexión${created === 1 ? "" : "es"} creada${created === 1 ? "" : "s"}`);
      if (failed) notifyWarning(`${failed} no se pudieron crear`, "Puede que ya existieran.");
      setCandidates(null);
    } finally {
      setApplying(false);
    }
  }

  async function handleExport(format: keyof typeof FORMATOS) {
    if (!clientId) return;
    setExporting(format);
    try { await FORMATOS[format](clientId); }
    catch (err) { notifyError("No se pudo exportar", motivo(err)); }
    finally { setExporting(null); }
  }

  async function handleSave() {
    if (!result || !deviceId) return;
    setSaving(true);
    try {
      await saveDeviceConfig({
        device_id: Number(deviceId), vendor_detected: result.vendor, parsed_json: JSON.stringify(result),
        parse_warnings: result.warnings.length ? JSON.stringify(result.warnings) : null,
        raw_config: wantsToSaveRaw ? rawText : null,
      });
      notifySuccess("Configuración guardada");
    } catch (err) {
      notifyError("No se pudo guardar", motivo(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-stack">
      <CargaConfiguracion dispositivos={devices} dispositivo={deviceId} onDispositivo={setDeviceId} archivo={fileName} onArchivo={(file) => void handleFile(file)} />

      {rejected && (
        <article className={`panel ${s.rechazo}`} role="alert">
          <p className={s.textoRechazo}><AlertTriangle size={18} aria-hidden /> {rejected}</p>
        </article>
      )}

      {result && (
        <ResultadoConfiguracion resultado={result} conDispositivo={Boolean(deviceId)}
          estado={{ analizando: deducing, guardando: saving, guardarOriginal: wantsToSaveRaw }}
          on={{ deducir: handleDeduce, guardar: handleSave, guardarOriginal: setWantsToSaveRaw }} />
      )}

      {clientId && (
        <article className="panel">
          <p className="eyebrow">Exportar diagrama de topología</p>
          <div className={s.acciones}>
            {(Object.keys(FORMATOS) as (keyof typeof FORMATOS)[]).map((f) => (
              <button key={f} type="button" className="button button-secondary" disabled={exporting === f} onClick={() => handleExport(f)}>
                {exporting === f ? "Exportando…" : f === "drawio" ? "drawio" : f.toUpperCase()}
              </button>
            ))}
          </div>
        </article>
      )}

      <article className="panel">
        <p className="eyebrow">Comandos soportados</p>
        <p className={s.notaComandos}>
          Solo Cisco IOS. Sintaxis fuera de esta lista dentro de un bloque <code>interface</code> o <code>vlan</code> queda registrada arriba
          como advertencia; el resto del archivo (aaa, crypto, ntp, banners, ACLs, líneas con/vty, etc.) está fuera de alcance y se ignora sin interpretarlo.
        </p>
        <ul className={s.comandos}>{SUPPORTED_COMMANDS.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      </article>

      <ConexionesDeducidas candidatos={candidates} elegidos={selectedCandidates} aplicando={applying}
        on={{ alternar: toggleCandidate, aplicar: handleApply, cerrar: () => setCandidates(null) }} />
    </div>
  );
}
