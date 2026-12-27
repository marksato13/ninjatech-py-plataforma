"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchX } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";

import s from "./filtro-lista.module.css";

/**
 * D-28: un solo modelo de búsqueda y filtro para Tickets, Proyectos y Trabajos del portal.
 * Las listas llegan completas, así que se filtra en la web. Lo elegido vive en la
 * dirección (`?q=` y `?estado=`): al volver atrás o al compartir el enlace, sigue igual.
 */

export type OpcionEstado = { valor: string; texto: string };

/** Sin mayúsculas ni tildes: «camara» encuentra «Cámara». */
export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

/** Todas las palabras buscadas aparecen en alguno de los textos. */
export function coincide(textos: (string | number | null | undefined)[], busqueda: string): boolean {
  const palabras = normalizar(busqueda).split(/\s+/).filter(Boolean);
  if (!palabras.length) return true;
  const todo = normalizar(textos.filter(t => t !== null && t !== undefined).join(" "));
  return palabras.every(p => todo.includes(p));
}

export type Filtro = { q: string; estado: string };

export function useFiltroUrl(predeterminado = "") {
  const params = useSearchParams();
  const router = useRouter();
  const ruta = usePathname();
  const desdeUrl = params.get("q") ?? "";
  const estado = params.get("estado") ?? predeterminado;
  // El campo de texto lleva su propio estado: así el cursor no salta mientras la dirección se actualiza.
  const [q, setQ] = useState(desdeUrl);

  function escribir(cambio: Partial<Filtro>) {
    const siguiente = new URLSearchParams(params.toString());
    for (const [clave, valor] of Object.entries(cambio)) {
      const vacio = valor === "" || (clave === "estado" && valor === predeterminado);
      if (vacio) siguiente.delete(clave);
      else siguiente.set(clave, valor);
    }
    const texto = siguiente.toString();
    router.replace(texto ? `${ruta}?${texto}` : ruta, { scroll: false });
  }

  return {
    q,
    estado,
    hay: q.trim() !== "" || estado !== predeterminado,
    cambiar(cambio: Partial<Filtro>) {
      if (cambio.q !== undefined) setQ(cambio.q);
      escribir(cambio);
    },
    limpiar() {
      setQ("");
      escribir({ q: "", estado: predeterminado });
    },
  };
}

type Props = {
  filtro: ReturnType<typeof useFiltroUrl>;
  opciones: OpcionEstado[];
  /** Qué se puede buscar, dicho para quien no ve el campo: «Buscar tickets por número o título». */
  buscarEn: string;
  total: number | null;
  /** «ticket» y «tickets». */
  nombre: [string, string];
};

export function FiltroLista({ filtro, opciones, buscarEn, total, nombre }: Props) {
  return (
    <div className={s.filtros} role="search">
      <label className={s.campo}>
        <span className="sr-only">{buscarEn}</span>
        <input type="search" className="input" placeholder="Buscar" value={filtro.q}
          onChange={e => filtro.cambiar({ q: e.target.value })}
          onKeyDown={e => { if (e.key === "Escape" && filtro.q) filtro.cambiar({ q: "" }); }} />
      </label>
      <label className={s.campo}>
        <span className="sr-only">Filtrar por estado</span>
        <select className="input" value={filtro.estado} onChange={e => filtro.cambiar({ estado: e.target.value })}>
          {opciones.map(o => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
        </select>
      </label>
      {filtro.hay && (
        <button className="button button-ghost button-sm" type="button" onClick={filtro.limpiar}>Quitar filtros</button>
      )}
      <span className={s.contador} aria-live="polite">
        {total === null ? "" : `${total} ${total === 1 ? nombre[0] : nombre[1]}`}
      </span>
    </div>
  );
}

/** Hay datos, pero ninguno cumple los filtros: no es lo mismo que una lista vacía. */
export function SinResultados({ onLimpiar }: { onLimpiar: () => void }) {
  return (
    <EmptyState icon={SearchX} title="Sin resultados con estos filtros."
      description="Prueba con otras palabras o quita los filtros para ver todo."
      action={{ label: "Quitar filtros", onClick: onLimpiar }} />
  );
}
