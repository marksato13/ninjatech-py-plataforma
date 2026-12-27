import { FileWarning, ShieldAlert } from "lucide-react";
import { hygieneAlerts, summarizeConfig, type ParseResult } from "@/lib/config-parser";
import s from "./config.module.css";

type Props = {
  resultado: ParseResult;
  /** Sin dispositivo elegido, solo se mira: no se guarda ni se aplica a la topología. */
  conDispositivo: boolean;
  estado: { analizando: boolean; guardando: boolean; guardarOriginal: boolean };
  on: { deducir: () => void; guardar: () => void; guardarOriginal: (si: boolean) => void };
};

/** Lo que se entendió del archivo: resumen, alertas, sintaxis no reconocida, interfaces, VLAN y rutas. */
export function ResultadoConfiguracion({ resultado: r, conDispositivo, estado, on }: Props) {
  const alertas = hygieneAlerts(r);
  return (
    <>
      <article className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Resumen</p>
            <h3 className={s.resumen}>{summarizeConfig(r)}</h3>
          </div>
          {conDispositivo && (
            <div className={s.acciones}>
              <button type="button" className="button button-secondary" disabled={estado.analizando} onClick={on.deducir}>{estado.analizando ? "Analizando…" : "Aplicar a la topología"}</button>
              <button type="button" className="button button-primary" disabled={estado.guardando} onClick={on.guardar}>{estado.guardando ? "Guardando…" : "Guardar en el dispositivo"}</button>
            </div>
          )}
        </div>
        {conDispositivo && (
          <label className={s.opcion}>
            <input type="checkbox" checked={estado.guardarOriginal} onChange={(e) => on.guardarOriginal(e.target.checked)} />
            Guardar también el archivo original (texto sin procesar)
          </label>
        )}
      </article>

      {alertas.length > 0 && (
        <article className={`panel ${s.aviso}`}>
          <p className={`eyebrow ${s.tituloAviso}`}><ShieldAlert size={16} aria-hidden /> Alertas de higiene ({alertas.length})</p>
          <ul className={s.lista}>{alertas.map((a, i) => <li key={i}>{a.message}</li>)}</ul>
        </article>
      )}

      {r.warnings.length > 0 && (
        <article className={`panel ${s.aviso}`}>
          <p className={`eyebrow ${s.tituloAviso}`}><FileWarning size={16} aria-hidden /> Sintaxis no reconocida ({r.warnings.length})</p>
          <ul className={s.listaSecundaria}>{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </article>
      )}

      <article className="panel">
        <p className="eyebrow">Interfaces</p>
        <div className="table-like">
          <div className="table-row table-head !grid-cols-[1.2fr_1fr_1fr_1fr_1.5fr] max-[900px]:!hidden">
            <span>Interfaz</span><span>Modo</span><span>VLAN</span><span>IP</span><span>Descripción</span>
          </div>
          {r.interfaces.map((iface, i) => (
            <div className="table-row !grid-cols-[1.2fr_1fr_1fr_1fr_1.5fr] max-[900px]:!grid-cols-[minmax(0,1fr)] [overflow-wrap:anywhere]" key={i}>
              <span className={s.nombre}>{iface.name}</span>
              <span>
                <span className={`badge ${iface.adminStatus === "down" ? "badge-archived" : "badge-active"}`}>
                  {iface.mode ?? "sin definir"} · {iface.adminStatus === "down" ? "apagada" : "activa"}
                </span>
              </span>
              <span className={s.secundario}>
                {iface.mode === "trunk"
                  ? `troncal${iface.nativeVlan ? ` (nativa ${iface.nativeVlan})` : ""}${iface.allowedVlans ? `: ${iface.allowedVlans}` : ""}`
                  : iface.accessVlan ?? "—"}
              </span>
              <span className={s.secundario}>{iface.ipAddress ? `${iface.ipAddress} / ${iface.subnetMask}` : "—"}</span>
              <span className={s.secundario}>{iface.description ?? "—"}</span>
            </div>
          ))}
          {r.interfaces.length === 0 && <div className="empty-state">No se detectaron interfaces en este archivo.</div>}
        </div>
      </article>

      {(r.vlans.length > 0 || r.staticRoutes.length > 0) && (
        <div className="grid gap-4 grid-cols-2 max-[900px]:grid-cols-1 [&>*]:min-w-0 [overflow-wrap:anywhere]">
          <article className="panel">
            <p className="eyebrow">VLANs</p>
            {r.vlans.length === 0 ? <div className="empty-state">Sin VLANs declaradas a nivel global.</div>
              : <ul className={s.listaNormal}>{r.vlans.map((v, i) => <li key={i}>VLAN {v.id}{v.name ? `: ${v.name}` : ""}</li>)}</ul>}
          </article>
          <article className="panel">
            <p className="eyebrow">Rutas estáticas</p>
            {r.staticRoutes.length === 0 ? <div className="empty-state">Sin rutas estáticas.</div>
              : <ul className={s.listaNormal}>{r.staticRoutes.map((ruta, i) => <li key={i}>{ruta.destination}/{ruta.mask} → {ruta.nextHop}</li>)}</ul>}
          </article>
        </div>
      )}
    </>
  );
}
