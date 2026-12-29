"use client";

import { useQuery } from "@tanstack/react-query";
import { getMyServices } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { QueryNotice } from "@/components/dashboard/inicio/personal-chart";

export function MyServices({ viewerId }: { viewerId: number }) {
  const query = useQuery({
    queryKey: QK.myServices(viewerId),
    queryFn: ({ signal }) => getMyServices(signal),
    gcTime: 0,
    retry: false,
    refetchInterval: 30_000,
  });

  return (
    <section aria-label="Mis servicios vinculados" className="panel grid gap-3">
      <h3>Mis servicios vinculados</h3>
      {!query.isSuccess ? <QueryNotice name="tus servicios" query={query} /> :
        query.data.length === 0 ? <p className="muted-small">Todavía no tienes servicios vinculados vigentes.</p> :
          query.data.map(({ id, title, requirements }) => {
            const covered = requirements?.filter(item => (item.approved_level ?? 0) >= item.minimum_level).length;
            return (
              <article key={id} className="grid gap-2 border-t border-[var(--line)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="break-words">{title}</h4>
                  {requirements && requirements.length > 0 && (
                    <span className="badge">{covered} de {requirements.length} requisitos cumplidos</span>
                  )}
                </div>
                {!requirements ? <p className="muted-small">Consulta de habilidades restringida.</p> :
                  !requirements.length ? <p className="muted-small">Sin requisitos de habilidad registrados.</p> :
                    <ul className="grid gap-2">
                      {requirements.map(item => (
                        <li key={item.name} className="flex flex-wrap justify-between gap-2">
                          <span>{item.name} · mínimo {item.minimum_level}</span>
                          <span className="muted-small">{item.approved_level === null ? "Sin nivel aprobado" :
                            "Tu nivel aprobado es " + item.approved_level}</span>
                        </li>
                      ))}
                    </ul>}
              </article>
            );
          })}
    </section>
  );
}
