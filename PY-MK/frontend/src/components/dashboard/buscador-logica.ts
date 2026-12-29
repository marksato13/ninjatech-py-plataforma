import type { ResultadoBusqueda, TipoResultado } from "@/lib/api";

export const MINIMO = 2;
export const ESPERA_MS = 250;

const GRUPOS: { tipo: TipoResultado; titulo: string }[] = [
  { tipo: "client", titulo: "Clientes" },
  { tipo: "project", titulo: "Proyectos" },
  { tipo: "ticket", titulo: "Tickets" },
  { tipo: "work_order", titulo: "Órdenes de trabajo" },
  { tipo: "quote", titulo: "Cotizaciones" },
];

/** Los resultados por grupo, en un orden fijo, con su posición para el teclado. */
export function agrupar(resultados: ResultadoBusqueda[]) {
  let i = 0;
  return GRUPOS.map(({ tipo, titulo }) => ({
    tipo, titulo,
    items: resultados.filter((r) => r.type === tipo).map((r) => ({ ...r, indice: i++ })),
  })).filter((g) => g.items.length > 0);
}

/** Flecha abajo o arriba: da la vuelta en los extremos. Sin resultados, ninguno activo. */
export function mover(actual: number, paso: 1 | -1, total: number): number {
  if (total === 0) return -1;
  if (actual < 0) return paso === 1 ? 0 : total - 1;
  return (actual + paso + total) % total;
}

/** Ctrl+K o ⌘K, sin Alt ni Mayúsculas. */
export function esAtajo(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }) {
  return e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
}

/**
 * Solo cuenta la última búsqueda: una respuesta atrasada (de lo que se escribía antes) se
 * descarta aunque llegue después, y la anterior se cancela al empezar otra.
 */
export function crearBuscador(buscar: (q: string, signal: AbortSignal) => Promise<{ results: ResultadoBusqueda[] }>) {
  let ultima = 0;
  let control: AbortController | null = null;
  return {
    async pedir(q: string): Promise<{ vigente: boolean; results?: ResultadoBusqueda[]; error?: unknown }> {
      const mia = ++ultima;
      control?.abort();
      control = new AbortController();
      try {
        const r = await buscar(q, control.signal);
        return mia === ultima ? { vigente: true, results: r.results } : { vigente: false };
      } catch (error) {
        return mia === ultima ? { vigente: true, error } : { vigente: false };
      }
    },
    cancelar() {
      ultima++;
      control?.abort();
      control = null;
    },
  };
}
