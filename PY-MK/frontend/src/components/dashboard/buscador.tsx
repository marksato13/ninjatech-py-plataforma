"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

import { searchAll, type ResultadoBusqueda } from "@/lib/api";
import { Modal } from "@/components/ui/modal";
import { agrupar, crearBuscador, ESPERA_MS, esAtajo, MINIMO, mover } from "./buscador-logica";
import s from "./buscador.module.css";

type Estado =
  | { fase: "corto" }
  | { fase: "buscando" }
  | { fase: "listo"; results: ResultadoBusqueda[] }
  | { fase: "error" };

/**
 * D-41 · buscador general, en la barra superior y con Ctrl+K (⌘K en Mac). Solo muestra lo que
 * la persona ya puede abrir: eso lo decide el servidor. Se maneja entero con teclado y descarta
 * las respuestas que llegan tarde.
 */
export function Buscador() {
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    function alPulsar(e: globalThis.KeyboardEvent) {
      if (!esAtajo(e)) return;
      e.preventDefault();
      setAbierto(true);
    }
    document.addEventListener("keydown", alPulsar);
    return () => document.removeEventListener("keydown", alPulsar);
  }, []);

  return (
    <>
      <button className={`button button-ghost ${s.abrir}`} type="button" aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K" onClick={() => setAbierto(true)}>
        <Search size={18} aria-hidden="true" /> <span className={s.rotulo}>Buscar</span>
        <kbd className={s.atajo}>Ctrl K</kbd>
      </button>
      <Modal isOpen={abierto} title="Buscar" size="simple" onClose={() => setAbierto(false)}>
        <Panel onIr={() => setAbierto(false)} />
      </Modal>
    </>
  );
}

function Panel({ onIr }: { onIr: () => void }) {
  const router = useRouter();
  const listaId = useId();
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState<Estado>({ fase: "corto" });
  const [activo, setActivo] = useState(-1);
  const buscador = useRef(crearBuscador(searchAll));
  const grupos = useMemo(() => (estado.fase === "listo" ? agrupar(estado.results) : []), [estado]);
  const total = estado.fase === "listo" ? estado.results.length : 0;
  const plano = grupos.flatMap((g) => g.items);

  async function lanzar(q: string) {
    setEstado({ fase: "buscando" });
    const r = await buscador.current.pedir(q);
    if (!r.vigente) return; // llegó tarde: ya se escribió otra cosa
    setEstado(r.error ? { fase: "error" } : { fase: "listo", results: r.results ?? [] });
    setActivo(-1);
  }

  function escribir(valor: string) {
    setTexto(valor);
    if (valor.trim().length < MINIMO) {
      buscador.current.cancelar();
      setEstado({ fase: "corto" });
      setActivo(-1);
    }
  }

  useEffect(() => {
    const q = texto.trim();
    if (q.length < MINIMO) return;
    const espera = setTimeout(() => void lanzar(q), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [texto]);

  useEffect(() => () => buscador.current.cancelar(), []);

  function ir(r: ResultadoBusqueda) {
    onIr();
    router.push(r.href);
  }

  function teclas(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActivo((a) => mover(a, e.key === "ArrowDown" ? 1 : -1, total));
    } else if (e.key === "Enter" && activo >= 0 && plano[activo]) {
      e.preventDefault();
      ir(plano[activo]);
    }
  }

  const opcionId = (i: number) => `${listaId}-${i}`;
  return (
    <div className={s.panel}>
      <input
        className={s.campo}
        type="search"
        role="combobox"
        aria-label="Buscar clientes, proyectos, tickets, órdenes y cotizaciones"
        aria-expanded={total > 0}
        aria-controls={listaId}
        aria-autocomplete="list"
        aria-activedescendant={activo >= 0 ? opcionId(activo) : undefined}
        placeholder="Nombre, título o número"
        autoFocus
        maxLength={100}
        value={texto}
        onChange={(e) => escribir(e.target.value)}
        onKeyDown={teclas}
      />
      <div aria-live="polite" className={s.estado}>
        {estado.fase === "corto" && <p className="muted-small">Escribe al menos {MINIMO} letras.</p>}
        {estado.fase === "buscando" && <p className="muted-small">Buscando…</p>}
        {estado.fase === "error" && (
          <p className="muted-small" role="alert">
            No se pudo buscar.{" "}
            <button className="button button-ghost button-sm" type="button" onClick={() => void lanzar(texto.trim())}>Reintentar</button>
          </p>
        )}
        {estado.fase === "listo" && total === 0 && <p className="muted-small">Nada coincide con «{texto.trim()}».</p>}
      </div>
      <div id={listaId} role="listbox" aria-label="Resultados" className={s.lista}>
        {grupos.map((g) => (
          <div key={g.tipo} role="group" aria-label={g.titulo}>
            <p className={s.grupo} aria-hidden="true">{g.titulo}</p>
            {g.items.map((r) => (
              <div key={`${r.type}-${r.id}`} id={opcionId(r.indice)} role="option" aria-selected={r.indice === activo}
                className={`${s.opcion} ${r.indice === activo ? s.activa : ""}`}
                onMouseEnter={() => setActivo(r.indice)} onMouseDown={(e) => e.preventDefault()} onClick={() => ir(r)}>
                <strong>{r.title}</strong>
                <span className="muted-small">{r.subtitle}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
