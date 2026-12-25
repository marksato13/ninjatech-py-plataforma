"use client";

import { type CSSProperties, useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  COLOR_ESTADO,
  NOMBRE_EQUIPO,
  NOMBRE_ESTADO,
  NOMBRE_HERRAMIENTA,
} from "@/components/oficina/escena";
import {
  actualizarMiPresencia,
  getOficina,
  type CambioPresencia,
  type EquipoOficina,
  type EstadoElegible,
  type EstadoOficina,
  type HerramientaOficina,
  type PersonaOficina,
} from "@/lib/api/oficina";
import { notifyError } from "@/lib/alerts";
import { SESSION_CHANGED, getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import s from "./oficina.module.css";

/**
 * Three.js no se carga en el servidor y pesa demasiado para el paquete común:
 * entra solo cuando alguien abre esta ruta.
 */
const PlantaOficina = dynamic(
  () => import("@/components/oficina/planta").then((m) => m.PlantaOficina),
  { ssr: false, loading: () => <div className={s.cargando}>Abriendo la oficina…</div> },
);

const PALETA_ROPA = ["#3b82f6", "#22c55e", "#ef4444", "#a855f7", "#f59e0b", "#14b8a6", "#ec4899"];
const PALETA_PELO = ["#2b1d12", "#6b4423", "#c89f6a", "#1a1a1a", "#8b2e2e", "#4a4a4a"];

/** Quién soy, leído de la sesión del navegador.
 *
 *  Con `useSyncExternalStore` y no con un efecto que llame a `setState`: en el
 *  servidor no hay `localStorage`, y el efecto provocaba un render en cascada
 *  nada más montar. Además así la pantalla reacciona si la sesión cambia en
 *  otra pestaña.
 */
function useMiId(): number | null {
  return useSyncExternalStore(
    (avisar) => {
      window.addEventListener(SESSION_CHANGED, avisar);
      window.addEventListener("storage", avisar);
      return () => {
        window.removeEventListener(SESSION_CHANGED, avisar);
        window.removeEventListener("storage", avisar);
      };
    },
    () => getStoredUser()?.id ?? null,
    () => null,
  );
}

export default function PaginaOficina() {
  const qc = useQueryClient();
  const yo = useMiId();
  const [elegidoManual, setElegidoManual] = useState<number | null>(null);
  // Sin elección propia se mira la ficha de uno mismo, que es lo que casi
  // siempre se quiere al entrar.
  const elegido = elegidoManual ?? yo;
  const setElegido = setElegidoManual;

  const { data, isLoading } = useQuery({
    queryKey: QK.oficina(),
    queryFn: getOficina,
    // Refresco corto: la gracia de la oficina es ver quién entra y quién sale.
    // No es tiempo real de verdad, y no se finge que lo sea.
    refetchInterval: 15_000,
  });

  const guardar = useMutation({
    mutationFn: (cambio: CambioPresencia) => actualizarMiPresencia(cambio),
    onSuccess: (persona) => {
      // Se escribe la respuesta en la caché en vez de invalidar: evita el
      // parpadeo de la planta entera por cambiar un color.
      qc.setQueryData(QK.oficina(), (previo: typeof data) =>
        previo
          ? { ...previo, people: previo.people.map((p) => (p.user_id === persona.user_id ? persona : p)) }
          : previo,
      );
    },
    onError: () => notifyError("No se pudo guardar el cambio en la oficina"),
  });

  const gente = useMemo(() => data?.people ?? [], [data]);
  const miFicha = gente.find((p) => p.user_id === yo) ?? null;
  const fichaElegida = gente.find((p) => p.user_id === elegido) ?? null;
  const puedoEditar = fichaElegida !== null && fichaElegida.user_id === yo;

  const presentes = gente.filter((p) => p.status !== "ausente").length;

  return (
    <div className={s.pagina}>
      <header className={s.cabecera}>
        <div>
          <h2>Oficina</h2>
          <p className={s.sub}>
            {isLoading
              ? "Cargando…"
              : `${presentes} de ${gente.length} en la oficina ahora mismo`}
          </p>
        </div>
      </header>

      <div className={s.cuerpo}>
        <PlantaOficina gente={gente} elegido={elegido} onElegir={setElegido} />

        <aside className={s.panel}>
          <h2 className={s.titulo}>Quién está</h2>
          <ul className={s.lista}>
            {gente.map((p) => (
              <li key={p.user_id}>
                <button
                  type="button"
                  className={s.fila}
                  aria-pressed={p.user_id === elegido}
                  onClick={() => setElegido(p.user_id)}
                >
                  <span className={s.avatar} style={{ background: p.outfit_color }}>
                    {p.initials}
                  </span>
                  <span className={s.datos}>
                    <span className={s.nombre}>
                      {p.full_name}
                      {p.user_id === yo && <span className={s.tuyo}>tú</span>}
                    </span>
                    <span className={s.estado} style={{ "--estado": COLOR_ESTADO[p.status] } as CSSProperties}>
                      {NOMBRE_ESTADO[p.status]}
                    </span>
                    <span className={s.equipo}>
                      {p.device_label || NOMBRE_EQUIPO[p.device_kind]}
                      {p.tools.length > 0 &&
                        ` · ${p.tools.map((t) => NOMBRE_HERRAMIENTA[t] ?? t).join(", ")}`}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {fichaElegida && !puedoEditar && (
            <p className={s.aviso}>
              Solo puedes editar tu propio sitio. La oficina enseña quién está; no sirve
              para cambiar el estado de nadie más.
            </p>
          )}

          {miFicha && puedoEditar && (
            <Editor
              ficha={miFicha}
              estados={data?.choosable_states ?? []}
              equipos={data?.devices ?? []}
              herramientas={data?.tool_catalog ?? []}
              guardando={guardar.isPending}
              onGuardar={(cambio) => guardar.mutate(cambio)}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

interface EditorProps {
  ficha: PersonaOficina;
  estados: EstadoElegible[];
  equipos: EquipoOficina[];
  herramientas: HerramientaOficina[];
  guardando: boolean;
  onGuardar: (cambio: CambioPresencia) => void;
}

function Editor({ ficha, estados, equipos, herramientas, guardando, onGuardar }: EditorProps) {
  // La etiqueta del equipo se escribe a mano, así que se guarda al salir del
  // campo y no en cada tecla.
  const [etiqueta, setEtiqueta] = useState(ficha.device_label ?? "");
  // Ajuste durante el render en vez de un efecto: si el valor llega cambiado
  // del servidor hay que reflejarlo, y hacerlo en `useEffect` pinta una vez
  // con el texto viejo antes de corregirlo.
  const [ultimoGuardado, setUltimoGuardado] = useState(ficha.device_label);
  if (ficha.device_label !== ultimoGuardado) {
    setUltimoGuardado(ficha.device_label);
    setEtiqueta(ficha.device_label ?? "");
  }

  function alternar(h: HerramientaOficina) {
    const tiene = ficha.tools.includes(h);
    onGuardar({ tools: tiene ? ficha.tools.filter((x) => x !== h) : [...ficha.tools, h] });
  }

  return (
    <section className={s.editor} aria-busy={guardando}>
      <h2 className={s.titulo}>Mi sitio</h2>

      <label className={s.etiqueta} htmlFor="of-estado">
        Qué estoy haciendo
      </label>
      <select
        id="of-estado"
        className={s.campo}
        // `chosen_status` y no `status`: el desplegable debe enseñar lo que
        // esta persona eligió, no el estado que se está dibujando. Si enseñara
        // el resultado, quien está en `auto` vería «Programando» y creería
        // haberlo fijado a mano.
        value={ficha.chosen_status}
        onChange={(e) => onGuardar({ status: e.target.value as EstadoElegible })}
      >
        <option value="auto">Que se note solo</option>
        {estados
          .filter((e) => e !== "auto")
          .map((e) => (
            <option key={e} value={e}>
              {NOMBRE_ESTADO[e as EstadoOficina] ?? e}
            </option>
          ))}
      </select>
      <p className={s.ayuda}>
        {ficha.chosen_status === "auto"
          ? `Sale de la pantalla en la que estés. Ahora: ${NOMBRE_ESTADO[ficha.status] ?? ficha.status}.`
          : "Fijado a mano. No cambia aunque navegues por el panel."}
      </p>

      <label className={s.etiqueta} htmlFor="of-equipo">
        Mi equipo
      </label>
      <select
        id="of-equipo"
        className={s.campo}
        value={ficha.device_kind}
        onChange={(e) => onGuardar({ device_kind: e.target.value as EquipoOficina })}
      >
        {equipos.map((e) => (
          <option key={e} value={e}>
            {NOMBRE_EQUIPO[e] ?? e}
          </option>
        ))}
      </select>

      <label className={s.etiqueta} htmlFor="of-etiqueta">
        Modelo exacto
      </label>
      <input
        id="of-etiqueta"
        className={s.campo}
        type="text"
        maxLength={60}
        placeholder="ThinkPad X1 Carbon"
        value={etiqueta}
        onChange={(e) => setEtiqueta(e.target.value)}
        onBlur={() => {
          if (etiqueta !== (ficha.device_label ?? "")) onGuardar({ device_label: etiqueta });
        }}
      />

      <fieldset className={s.grupo}>
        <legend className={s.etiqueta}>Con qué trabajo</legend>
        <div className={s.fichas}>
          {herramientas.map((h) => (
            <button
              key={h}
              type="button"
              className={s.ficha}
              aria-pressed={ficha.tools.includes(h)}
              onClick={() => alternar(h)}
            >
              {NOMBRE_HERRAMIENTA[h] ?? h}
            </button>
          ))}
        </div>
      </fieldset>

      <Paleta
        titulo="Color de ropa"
        colores={PALETA_ROPA}
        actual={ficha.outfit_color}
        onElegir={(c) => onGuardar({ outfit_color: c })}
      />
      <Paleta
        titulo="Color de pelo"
        colores={PALETA_PELO}
        actual={ficha.hair_color}
        onElegir={(c) => onGuardar({ hair_color: c })}
      />
    </section>
  );
}

function Paleta({
  titulo,
  colores,
  actual,
  onElegir,
}: {
  titulo: string;
  colores: string[];
  actual: string;
  onElegir: (color: string) => void;
}) {
  return (
    <fieldset className={s.grupo}>
      <legend className={s.etiqueta}>{titulo}</legend>
      <div className={s.colores}>
        {colores.map((c) => (
          <button
            key={c}
            type="button"
            className={s.color}
            style={{ background: c }}
            aria-pressed={c === actual}
            aria-label={`${titulo}: ${c}`}
            onClick={() => onElegir(c)}
          />
        ))}
      </div>
    </fieldset>
  );
}
