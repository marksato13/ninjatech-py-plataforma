import Link from "next/link";
import type { ReactNode } from "react";
import { Activity, AlertTriangle, Clock, Server } from "lucide-react";

import type { DeviceItem, IntegrationItem, SecurityReviewItem } from "@/lib/api";
import { textoHace, textoLicencia } from "@/lib/consolas";

import type { Consulta } from "./consulta";
import { DIAS_SIN_REVISION, diasDesdeRevision, plural, resumenEquipos, tonoDeColor, type Tono } from "./datos";
import styles from "./ficha.module.css";

type Props = {
  consola: IntegrationItem;
  equipos: Consulta<DeviceItem[]>;
  revisiones: Consulta<SecurityReviewItem[]>;
};

type Indicador = { titulo: string; icono: ReactNode; cifra: ReactNode; tono: Tono; nota: string; tonoNota?: Tono; fuerte?: boolean; texto?: boolean };

/** Una cifra que no se pudo leer no es un cero: se ve como «—» y lo dice. */
function estadoBloque(consulta: Consulta<unknown>) {
  if (consulta.isLoading) return { cifra: "…", nota: "Cargando…" };
  if (consulta.isError) return { cifra: "—", nota: "No se pudo cargar" };
  return null;
}

function Tarjeta({ titulo, icono, cifra, tono, nota, tonoNota = "apagado", fuerte, texto }: Indicador) {
  return (
    <article className="metric-card panel">
      <div className={styles.cabeza}>
        {icono}
        <span className="eyebrow">{titulo}</span>
      </div>
      <strong className={texto ? styles.cifraTexto : styles.cifra} data-tono={tono}>{cifra}</strong>
      <span className={`${styles.nota} ${fuerte ? styles.notaFuerte : ""}`} data-tono={tonoNota}>{nota}</span>
    </article>
  );
}

const icono = (Icono: typeof Server, tono: Tono) => <Icono size={16} aria-hidden="true" className={styles.icono} data-tono={tono} />;

/** Aviso sobre las revisiones: ninguna ejecutada, o la última hace demasiado. */
export function AvisoRevision({ revisiones }: { revisiones: Consulta<SecurityReviewItem[]> }) {
  if (revisiones.isLoading || revisiones.isError || !revisiones.data) return null;
  const dias = diasDesdeRevision(revisiones.data);
  const ir = <Link href="/dashboard/security-reviews" className="button button-secondary button-sm">Ir a revisiones</Link>;
  if (dias === null) {
    return (
      <div className="state-panel flex flex-wrap items-center justify-between gap-3">
        <span>{revisiones.data.length === 0 ? "Esta consola todavía no tiene revisiones de seguridad." : "Esta consola tiene revisiones, pero ninguna ejecutada."}</span>
        {ir}
      </div>
    );
  }
  if (dias <= DIAS_SIN_REVISION) return null;
  return (
    <div className={`state-panel flex flex-wrap items-center justify-between gap-3 ${styles.avisoRevision}`}>
      <span>Última revisión {textoHace(dias)}. Conviene programar otra.</span>
      {ir}
    </div>
  );
}

/** Las cuatro cifras de la consola. Cada una depende solo de su propia consulta. */
export function Indicadores({ consola, equipos, revisiones }: Props) {
  const licencia = textoLicencia(consola.license_expires_at);
  const vencida = consola.is_license_expired ?? false;

  const cargaEquipos = estadoBloque(equipos);
  const cuenta = resumenEquipos(equipos.data ?? []);
  const cargaRevisiones = estadoBloque(revisiones);
  const lista = revisiones.data ?? [];
  const dias = diasDesdeRevision(lista);

  return (
    <div className="metrics-grid">
      <Tarjeta
        titulo="Equipos activos"
        icono={icono(Server, "marca")}
        cifra={cargaEquipos?.cifra ?? cuenta.activos}
        tono={cargaEquipos ? "apagado" : cuenta.activos > 0 ? "ok" : "apagado"}
        nota={cargaEquipos?.nota ?? `${cuenta.total} en total`}
      />
      <Tarjeta
        titulo="Pendientes de revisión"
        icono={icono(AlertTriangle, "aviso")}
        cifra={cargaEquipos?.cifra ?? cuenta.pendientes}
        tono={cargaEquipos ? "apagado" : cuenta.pendientes > 0 ? "aviso" : "ok"}
        nota={cargaEquipos?.nota ?? plural(cuenta.retirados, "retirado", "retirados")}
      />
      <Tarjeta
        titulo="Licencia"
        icono={icono(Clock, vencida ? "mal" : "marca")}
        cifra={consola.license_type || "—"}
        tono="texto"
        texto
        nota={licencia.label}
        tonoNota={tonoDeColor(licencia.color)}
        fuerte={vencida}
      />
      <Tarjeta
        titulo="Revisiones"
        icono={icono(Activity, "seguridad")}
        cifra={cargaRevisiones?.cifra ?? lista.length}
        tono={cargaRevisiones ? "apagado" : dias !== null ? "ok" : "apagado"}
        nota={cargaRevisiones?.nota ?? (dias !== null ? `Última ${textoHace(dias)}` : "Ninguna ejecutada")}
        tonoNota={!cargaRevisiones && dias !== null && dias > DIAS_SIN_REVISION ? "aviso" : "apagado"}
      />
    </div>
  );
}
