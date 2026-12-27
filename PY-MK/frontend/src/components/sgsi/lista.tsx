import { ChevronDown } from "lucide-react";
import { CAPAS, type VistaGuia } from "@/lib/sgsi/guia-datos";
import { ORDEN_CAPA, relacionados } from "./datos";
import { StepDetail } from "./detalle";
import s from "./mapa-guia.module.css";

/**
 * La versión de referencia de la guía: todo lo que muestra el mapa está aquí, también
 * la descripción de cada capa y las etiquetas de las flechas. Se maneja con teclado.
 */
export function StepList({ vista, grande = false }: { vista: VistaGuia; grande?: boolean }) {
  const otrasCapas = ORDEN_CAPA.filter((capa) => !vista.nodos.some((nodo) => nodo.capa === capa));
  const pasos = (
    <ol className={s.steps} role="list" aria-label={vista.titulo}>
      {vista.nodos.map((step) => {
        const links = relacionados(vista, step.id);
        return (
          <li key={step.id}>
            <details className={s.step}>
              <summary className={s.summary}>
                <span className={s.layer} data-capa={step.capa}><span aria-hidden />{CAPAS[step.capa].titulo}</span>
                <strong>{step.titulo}</strong>
                <span>{step.resumen}</span>
                <ChevronDown className={s.chevron} size={20} aria-hidden />
              </summary>
              <div className={s.detail}>
                <p className={s.capaDescripcion}>{CAPAS[step.capa].titulo}: {CAPAS[step.capa].descripcion}</p>
                <StepDetail activo={step} mobile={!grande} />
                {links.length > 0 && (
                  <>
                    <h4>Pasos relacionados</h4>
                    <ul>{links.map((link) => <li key={link.id}>{link.titulo}{link.etiqueta && ` (${link.etiqueta})`}</li>)}</ul>
                  </>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );

  if (!otrasCapas.length) return pasos;
  return (
    <>
      {pasos}
      <section className={s.detail} aria-label="Otras capas del mapa">
        <h4>Otras capas del mapa</h4>
        {otrasCapas.map((capa) => (
          <p className={s.capaDescripcion} key={capa}>
            <strong>{CAPAS[capa].titulo}</strong>: {CAPAS[capa].descripcion}
          </p>
        ))}
      </section>
    </>
  );
}
