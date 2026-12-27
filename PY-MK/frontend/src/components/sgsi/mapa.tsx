import { useCallback, useMemo, useState } from "react";
import { Background, Controls, Handle, MiniMap, Position, ReactFlow, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { X } from "lucide-react";
import { CAPAS, type NodoGuia, type VistaGuia } from "@/lib/sgsi/guia-datos";
import { construirGrafo, ORDEN_CAPA, type DatosNodo } from "./datos";
import { StepDetail } from "./detalle";
import s from "./mapa-guia.module.css";

function NodoMapa({ data }: NodeProps) {
  const { guia, seleccionado } = data as unknown as DatosNodo;
  return (
    <div className={s.nodo} data-capa={guia.capa} data-seleccionado={seleccionado || undefined}>
      <Handle type="target" position={Position.Top} className={s.asa} />
      <div className={s.cabeceraNodo}>
        <span aria-hidden className={s.punto} />
        <strong className={s.tituloNodo}>{guia.titulo}</strong>
      </div>
      <p className={s.resumenNodo}>{guia.resumen}</p>
      <Handle type="source" position={Position.Bottom} className={s.asa} />
    </div>
  );
}

const TIPOS_NODO = { guia: NodoMapa };

/** Una vista de la lista: lo mismo, dibujado como recorrido. Con movimiento reducido no se anima. */
export function GuideMap({ vista, sinMovimiento }: { vista: VistaGuia; sinMovimiento: boolean }) {
  const [activo, setActivo] = useState<NodoGuia | null>(null);
  const { nodes, edges } = useMemo(() => construirGrafo(vista, activo?.id ?? null, sinMovimiento), [vista, activo, sinMovimiento]);
  const alPulsarNodo = useCallback((_: unknown, nodo: Node) => {
    const guia = vista.nodos.find((n) => n.id === nodo.id) ?? null;
    setActivo((previo) => (previo?.id === guia?.id ? null : guia));
  }, [vista]);

  return (
    <>
      <div className={s.leyenda}>
        {ORDEN_CAPA.map((capa) => (
          <span key={capa} title={CAPAS[capa].descripcion} className={s.layer} data-capa={capa}><span aria-hidden />{CAPAS[capa].titulo}</span>
        ))}
      </div>
      <div className={s.zonaMapa}>
        <div className={s.lienzo}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={TIPOS_NODO} onNodeClick={alPulsarNodo} fitView fitViewOptions={{ padding: 0.18 }}
            proOptions={{ hideAttribution: false }} nodesDraggable={false} nodesConnectable={false}>
            <Background gap={18} size={1} color="var(--line)" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable className={s.miniMapa} />
          </ReactFlow>
        </div>
        {activo && (
          <aside className={s.panelDetalle}>
            <div className={s.cabeceraPanel}>
              <h3 className={s.tituloPanel}>{activo.titulo}</h3>
              <button type="button" onClick={() => setActivo(null)} aria-label="Cerrar detalle" className={`button button-ghost ${s.cerrar}`}><X size={15} aria-hidden /></button>
            </div>
            <span className={s.chipCapa} data-capa={activo.capa}>{CAPAS[activo.capa].titulo}</span>
            <StepDetail activo={activo} />
          </aside>
        )}
      </div>
      {!activo && (
        <p className={s.ayuda}>Pulsa cualquier paso para ver qué produce, con qué herramienta y qué cláusula de la norma lo respalda. La vista de lista tiene lo mismo y se recorre con el teclado.</p>
      )}
    </>
  );
}
