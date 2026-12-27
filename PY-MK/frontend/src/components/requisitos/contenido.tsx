import type { ReactNode } from "react";
import { MessageSquareWarning } from "lucide-react";
import type { ProjectEvidence, Requisito, VersionRequisitos } from "@/lib/api";
import { EvidenceLink } from "@/components/proyectos/evidencias";
import { fecha } from "@/components/portal/etiquetas";
import { ESTADO, TIPOS, type Modo } from "./datos";
import s from "./requisitos.module.css";

export function Insignia({ v }: { v: VersionRequisitos }) {
  const cuando = v.status === "enviado" ? v.sent_at : v.decided_at;
  return (
    <span className={`badge ${ESTADO[v.status].clase}`}>
      {ESTADO[v.status].texto}
      {cuando ? ` · ${fecha(cuando)}` : ""}
    </span>
  );
}

type Props = {
  v: VersionRequisitos;
  modo: Modo;
  evidenceByCode: Map<string, ProjectEvidence[]>;
  acciones?: (i: Requisito) => ReactNode;
};

/**
 * Los requisitos de una versión, por tipo. La nota interna solo se dibuja para el equipo,
 * aunque el servidor ya no se la envía al cliente.
 */
export function Contenido({ v, modo, evidenceByCode, acciones }: Props) {
  return (
    <div className={s.pila}>
      {v.summary ? <p className={`doc-summary ${s.texto}`}>{v.summary}</p> : null}
      {v.client_note ? (
        <div className={s.nota}>
          <MessageSquareWarning size={14} className={s.iconoNota} aria-hidden="true" />
          <p className={`doc-summary ${s.texto}`}>«{v.client_note}»</p>
        </div>
      ) : null}
      {TIPOS.map(({ clave, grupo }) => {
        const items = v.items.filter((i) => i.kind === clave);
        if (!items.length) return null;
        return (
          <div key={clave} className={s.grupo}>
            <p className={`card-label ${s.sinMargen}`}>{grupo}</p>
            {items.map((i) => (
              <div key={i.id} className={s.fila}>
                <div className={s.cabeceraFila}>
                  <strong className={s.titulo}><span className={`muted-small ${s.codigo}`}>{i.code}</span>{i.title}</strong>
                  {clave !== "fuera" && i.priority === "despues" ? <span className="badge badge-draft">Para después</span> : null}
                </div>
                {i.detail ? <p className={`doc-summary ${s.texto}`}>{i.detail}</p> : null}
                {modo === "equipo" && i.source_note ? <p className={`muted-small ${s.texto}`}>Nota interna: {i.source_note}</p> : null}
                {evidenceByCode.has(i.code) && (
                  <ul className="m-0 flex min-w-0 list-none flex-wrap gap-x-4 p-0">
                    {evidenceByCode.get(i.code)?.map((evidence) => (
                      <li key={evidence.id} className="min-w-0 max-w-full"><EvidenceLink evidence={evidence} compact /></li>
                    ))}
                  </ul>
                )}
                {acciones?.(i)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Versiones anteriores, plegadas. */
export function VersionesAnteriores({ versiones, modo, evidenceByCode }: { versiones: VersionRequisitos[]; modo: Modo; evidenceByCode: Map<string, ProjectEvidence[]> }) {
  if (!versiones.length) return null;
  return (
    <div className={s.grupo}>
      <p className={`card-label ${s.sinMargen}`}>Versiones anteriores</p>
      {versiones.map((v) => (
        <details key={v.id} className={s.anterior}>
          <summary className={s.resumenAnterior}>Versión {v.number} <Insignia v={v} /></summary>
          <Contenido v={v} modo={modo} evidenceByCode={evidenceByCode} />
        </details>
      ))}
    </div>
  );
}
