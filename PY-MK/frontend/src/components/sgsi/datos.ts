import type { Edge, Node } from "@xyflow/react";
import type { Capa, NodoGuia, VistaGuia } from "@/lib/sgsi/guia-datos";

/** Orden vertical de las capas en el lienzo y en la leyenda. */
export const ORDEN_CAPA: Capa[] = ["entrada", "registro", "generacion", "entrega"];

export type DatosNodo = { guia: NodoGuia; seleccionado: boolean };

/** Pasos a los que lleva un paso, con la etiqueta de la flecha del mapa. */
export function relacionados(vista: VistaGuia, id: string) {
  return vista.aristas
    .filter((arista) => arista.desde === id)
    .map((arista) => ({ id: arista.hacia, titulo: vista.nodos.find((n) => n.id === arista.hacia)?.titulo ?? arista.hacia, etiqueta: arista.etiqueta }));
}

/**
 * Nodos y aristas del mapa. Eje Y según la capa, eje X según el orden dentro de ella: se
 * lee de arriba abajo como el proceso real. Con movimiento reducido, las flechas no se animan.
 */
export function construirGrafo(vista: VistaGuia, activo: string | null, sinMovimiento: boolean): { nodes: Node[]; edges: Edge[] } {
  const porCapa = new Map<Capa, NodoGuia[]>();
  for (const n of vista.nodos) porCapa.set(n.capa, [...(porCapa.get(n.capa) ?? []), n]);
  const nodes: Node[] = ORDEN_CAPA.flatMap((capa, fila) => (porCapa.get(capa) ?? []).map((guia, columna) => ({
    id: guia.id,
    type: "guia",
    position: { x: columna * 270, y: fila * 165 },
    data: { guia, seleccionado: activo === guia.id } satisfies DatosNodo,
  })));
  const edges: Edge[] = vista.aristas.map((a) => ({
    id: `${a.desde}-${a.hacia}`,
    source: a.desde,
    target: a.hacia,
    label: a.etiqueta,
    animated: !sinMovimiento,
    style: { stroke: "var(--line-active)", strokeWidth: 1.5 },
    labelStyle: { fill: "var(--muted)", fontSize: 10 },
    labelBgStyle: { fill: "var(--bg-soft)" },
  }));
  return { nodes, edges };
}
