import { ExternalLink, Info } from "lucide-react";
import { ORIGEN_ETIQUETA, type NodoGuia } from "@/lib/sgsi/guia-datos";
import s from "./mapa-guia.module.css";

/** Lo que produce un paso, con qué herramienta y qué cláusula lo respalda. Igual en lista y mapa. */
export function StepDetail({ activo, mobile = false }: { activo: NodoGuia; mobile?: boolean }) {
  return (
    <>
      {activo.detalle.split("\n\n").map((parrafo, i) => <p key={i} className={s.parrafo}>{parrafo}</p>)}
      {activo.norma && (
        <p className={s.norma}><Info size={13} className={s.iconoNorma} aria-hidden />{activo.norma}</p>
      )}
      {activo.entregables && activo.entregables.length > 0 && (
        <>
          <h4 className={s.subtitulo}>Qué sale de aquí</h4>
          <ul className={s.entregables}>{activo.entregables.map((e) => <li key={e}>{e}</li>)}</ul>
        </>
      )}
      <h4 className={s.subtitulo}>Con qué se hace</h4>
      {activo.herramientas.map((h) => (
        <div key={h.nombre} className={s.herramienta}>
          <div className={s.cabeceraHerramienta}>
            <strong className={s.nombreHerramienta}>{h.nombre}</strong>
            <span className={s.origen} data-origen={h.origen}>{ORIGEN_ETIQUETA[h.origen]}</span>
            {h.url && (
              <a href={h.url} target="_blank" rel="noopener noreferrer" className={mobile ? s.toolLink : s.enlace} aria-label={`Abrir ${h.nombre}`}>
                <ExternalLink size={mobile ? 17 : 12} aria-hidden />
              </a>
            )}
          </div>
          <p className={s.papel}>{h.papel}</p>
          {h.limite && <p className={s.limite}><span aria-hidden>⚠ </span>{h.limite}</p>}
        </div>
      ))}
    </>
  );
}
