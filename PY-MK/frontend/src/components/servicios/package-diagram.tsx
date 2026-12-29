import { Package, Wrench } from "lucide-react";
import type { PackagePart } from "./ofertas";
import styles from "./package-diagram.module.css";

type DiagramPart = PackagePart & { unavailable?: boolean; readiness?: string | null };

function Tools({ tools }: { tools?: string[] }) {
  const labels = tools?.map((text) => text.trim()).filter(Boolean);
  return labels?.length ? (
    <span className={styles.tools}>
      <Wrench size={15} aria-hidden="true" />
      <span><span className="sr-only">Herramientas: </span>{labels.join(" · ")}</span>
    </span>
  ) : null;
}

/** Las líneas son decorativas. La relación padre/hijos queda en la figura y la lista. */
export function PackageDiagram({ title, tools, parts, example = false }: {
  title: string;
  tools?: string[];
  parts: DiagramPart[];
  example?: boolean;
}) {
  if (!parts.length) return null;
  const count = parts.length;
  return (
    <figure aria-label="Composición del paquete" className={styles.tree}>
      <figcaption className={styles.root}>
        <Package size={22} aria-hidden="true" />
        <span>
          <span className={styles.kicker}>{example ? "Ejemplo" : "Vista previa"} · {count} {count === 1 ? "componente" : "componentes"}</span>
          <strong>{title.trim() || "Paquete sin nombre"}</strong>
          <Tools tools={tools} />
        </span>
      </figcaption>
      <ul className={styles.branches}>
        {parts.map((part, index) => (
          <li key={index} className={styles.branch}>
            <div className={styles.child}>
              <strong>{part.title}</strong>
              {part.unavailable && <span className={styles.warning}>
                {part.readiness === "pilot" ? "En piloto" : part.readiness === "training" ? "En formación" :
                  part.readiness === "paused" ? "En pausa" : "No disponible"}
              </span>}
              {part.quantity !== undefined && (
                <span className={styles.measure}>
                  {part.quantity > 0 && part.unit?.trim() ? [part.quantity, part.unit.trim()].join(" ") : "Completa cantidad y unidad"}
                  {part.duration_months != null && <> · {part.duration_months} {part.duration_months === 1 ? "mes" : "meses"}</>}
                </span>
              )}
              <Tools tools={part.tools} />
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}
