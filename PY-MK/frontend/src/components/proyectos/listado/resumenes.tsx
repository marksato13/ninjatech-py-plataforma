import type { UseQueryResult } from "@tanstack/react-query";

type Resumen = { name: string; summary?: string | null };

/** Admin de línea: otros proyectos de sus líneas, solo con su resumen. */
export function ResumenesDeLinea({ consulta }: { consulta: UseQueryResult<Resumen[]> }) {
  if (consulta.isError) return <p role="alert" className="form-error">No se pudieron consultar los resúmenes.</p>;
  if (!consulta.isSuccess || !consulta.data.length) return null;
  return (
    <section className="panel" aria-labelledby="summary-heading">
      <h3 id="summary-heading">Otros proyectos de tus líneas</h3>
      <p className="muted-small">Solo resumen. El detalle está reservado al equipo.</p>
      <dl className="divide-y divide-[var(--line)]">
        {consulta.data.map(({ name, summary }, index) => (
          <div className="grid gap-1 py-3 [overflow-wrap:anywhere] md:grid-cols-[minmax(10rem,1fr)_3fr]" key={index}>
            <dt className="font-semibold">{name}</dt>
            <dd className="m-0 text-[var(--muted)]">{summary || "Sin resumen compartido"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
