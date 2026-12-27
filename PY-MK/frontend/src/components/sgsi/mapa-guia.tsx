"use client";

/**
 * Mapa guía del SGSI.
 *
 * Dibuja el recorrido de la documentación y qué herramienta cubre cada paso.
 * Todo el contenido vive en `lib/sgsi/guia-datos.ts`: este componente no sabe
 * nada de ISO 27001. La lista es la versión de referencia y el mapa, una vista
 * de ella: en móvil solo hay lista, y en escritorio se elige.
 */

import { useState, useSyncExternalStore } from "react";
import { VISTAS } from "@/lib/sgsi/guia-datos";
import { StepList } from "./lista";
import { GuideMap } from "./mapa";
import s from "./mapa-guia.module.css";

const SMALL_SCREEN = "(max-width: 920px)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function useConsulta(consulta: string, enServidor: boolean) {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(consulta);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(consulta).matches,
    () => enServidor,
  );
}

export function MapaGuiaSgsi() {
  const [vistaId, setVistaId] = useState(VISTAS[0].id);
  const [forma, setForma] = useState<"mapa" | "lista">("mapa");
  const mobile = useConsulta(SMALL_SCREEN, true);
  const sinMovimiento = useConsulta(REDUCED_MOTION, false);
  const vista = VISTAS.find((v) => v.id === vistaId) ?? VISTAS[0];
  const conMapa = !mobile && forma === "mapa";

  return (
    <div className={s.contenedor}>
      <div className={s.pestanas} role="group" aria-label="Qué recorrido ver">
        {VISTAS.map((v) => (
          <button key={v.id} type="button" aria-pressed={v.id === vistaId} onClick={() => setVistaId(v.id)}
            className={`${v.id === vistaId ? "button button-primary" : "button button-ghost"} ${s.pestana}`}>
            {v.titulo}
          </button>
        ))}
        <span className={s.proposito}>{vista.proposito}</span>
      </div>
      {!mobile && (
        <div className={s.pestanas} role="group" aria-label="Cómo verlo">
          <button type="button" aria-pressed={forma === "mapa"} onClick={() => setForma("mapa")} className={`button button-sm ${forma === "mapa" ? "button-secondary" : "button-ghost"}`}>Mapa</button>
          <button type="button" aria-pressed={forma === "lista"} onClick={() => setForma("lista")} className={`button button-sm ${forma === "lista" ? "button-secondary" : "button-ghost"}`}>Lista</button>
        </div>
      )}
      {conMapa ? <GuideMap key={vista.id} vista={vista} sinMovimiento={sinMovimiento} /> : <StepList key={vista.id} vista={vista} grande={!mobile} />}
    </div>
  );
}
