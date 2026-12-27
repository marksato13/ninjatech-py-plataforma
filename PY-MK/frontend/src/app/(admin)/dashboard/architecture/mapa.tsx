import type { ArchitectureModel } from "@/lib/api";

import { ALTO_NODO, ANCHO_NODO, disposicion, nombreCapa, nombreRelacion } from "./datos";
import styles from "./architecture.module.css";

const corto = (texto: string, max = 20) => (texto.length > max ? `${texto.slice(0, max - 1)}…` : texto);

/**
 * D-25: el mapa del modelo, dibujado a mano en SVG para no sumar una librería.
 * Es una vista de apoyo: la lista de debajo dice lo mismo y es la que se maneja con teclado.
 */
export function MapaModelo({ model }: { model: ArchitectureModel }) {
  if (!model.elements.length) return null;
  const { ancho, alto, filas, nodos, aristas } = disposicion(model);
  const titulo = `Mapa de ${model.name}`;
  const resumen = `${model.elements.length} elementos y ${(model.relationships ?? []).length} relaciones por capas. La lista de abajo tiene el mismo contenido.`;
  return (
    <figure className={styles.mapa}>
      <svg viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={`${titulo}. ${resumen}`}>
        <defs>
          <marker id={`flecha-${model.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className={styles.mapaFlecha} />
          </marker>
        </defs>
        {filas.map(f => (
          <text key={f.capa} x={8} y={f.y + ALTO_NODO / 2 + 4} className={styles.mapaCapa}>{nombreCapa(f.capa)}</text>
        ))}
        {aristas.map(a => {
          const x1 = a.desde.x + ANCHO_NODO / 2;
          const x2 = a.hasta.x + ANCHO_NODO / 2;
          const misma = a.desde.y === a.hasta.y;
          const y1 = misma ? a.desde.y + ALTO_NODO / 2 : a.desde.y + (a.desde.y < a.hasta.y ? ALTO_NODO : 0);
          const y2 = misma ? a.hasta.y + ALTO_NODO / 2 : a.hasta.y + (a.desde.y < a.hasta.y ? 0 : ALTO_NODO);
          const dx = misma ? (x1 < x2 ? ANCHO_NODO / 2 : -ANCHO_NODO / 2) : 0;
          return (
            <g key={a.id}>
              <line x1={x1 + dx} y1={y1} x2={x2 - dx} y2={y2} className={styles.mapaLinea} markerEnd={`url(#flecha-${model.id})`} />
              <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4} textAnchor="middle" className={styles.mapaTipo}>{nombreRelacion(a.tipo)}</text>
            </g>
          );
        })}
        {nodos.map(n => (
          <g key={n.id}>
            <rect x={n.x} y={n.y} width={ANCHO_NODO} height={ALTO_NODO} rx={8} className={`${styles.mapaNodo} ${styles[`capa_${n.capa}`] ?? ""}`} />
            <text x={n.x + ANCHO_NODO / 2} y={n.y + ALTO_NODO / 2 + 4} textAnchor="middle" className={styles.mapaNombre}>
              {corto(n.nombre)}
              <title>{n.nombre}</title>
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
