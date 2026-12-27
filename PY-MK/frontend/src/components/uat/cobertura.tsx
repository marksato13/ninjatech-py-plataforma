"use client";

import { useId, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, ChevronUp, CircleAlert } from "lucide-react";

import type { CasoAceptacion, CoberturaAceptacion } from "@/lib/api";

type ConsultaCobertura = Pick<UseQueryResult<CoberturaAceptacion>, "data" | "isPending" | "isError">;

const ESTADO_VERSION = {
  borrador: "Sin aprobar (borrador)",
  enviado: "Sin aprobar (enviada)",
  aprobado: "Aprobada",
  observado: "Sin aprobar (observada)",
};

export function Cobertura({ consulta, casos }: { consulta: ConsultaCobertura; casos: CasoAceptacion[] }) {
  const listaId = useId();
  const [expandida, setExpandida] = useState(false);
  const cobertura = consulta.data;
  const plegable = (cobertura?.items.length ?? 0) > 8;
  const visible = !plegable || expandida;
  const titulos = new Map(casos.map((c) => [c.id, c.title]));

  return (
    <section className="grid min-w-0 gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3.5">
      <h4 className="m-0">Cobertura de requisitos</h4>
      {consulta.isPending ? <p className="muted-small m-0" role="status">Cargando cobertura…</p>
        : consulta.isError ? <p className="form-error m-0" role="alert">No se pudo cargar la cobertura.</p>
        : !cobertura || cobertura.version_number === null ? <p className="muted-small m-0">Aún no hay una versión de requisitos.</p>
        : (
          <>
            <p className="muted-small m-0">
              Versión {cobertura.version_number} · {cobertura.version_status ? ESTADO_VERSION[cobertura.version_status] : "Sin aprobar"}
            </p>
            {cobertura.items.length === 0 ? <p className="muted-small m-0">No hay requisitos que probar en esta versión.</p> : (
              <>
                <p className="m-0 flex items-start gap-2 text-sm" role="status">
                  {cobertura.uncovered > 0 ? (
                    <>
                      <CircleAlert size={16} className="mt-0.5 flex-none text-[var(--warning)]" aria-hidden="true" />
                      {cobertura.uncovered} {cobertura.uncovered === 1 ? "requisito sin prueba" : "requisitos sin prueba"}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={16} className="mt-0.5 flex-none text-[var(--success)]" aria-hidden="true" />
                      Todos los requisitos tienen prueba
                    </>
                  )}
                </p>
                {plegable ? (
                  <button
                    className="button button-secondary min-h-11 justify-self-start"
                    type="button"
                    aria-expanded={visible}
                    aria-controls={listaId}
                    onClick={() => setExpandida(!expandida)}
                  >
                    {visible ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                    {visible ? "Ocultar requisitos" : "Ver requisitos"}
                  </button>
                ) : null}
                <div id={listaId} hidden={!visible}>
                  {visible ? (
                    <ul className="m-0 list-none p-0">
                      {cobertura.items.map((item) => {
                        const cubierta = item.case_ids.length > 0;
                        const Icono = cubierta ? CheckCircle2 : CircleAlert;
                        return (
                          <li key={item.code} className="flex min-w-0 items-start gap-2 border-t border-[var(--line)] py-2">
                            <Icono
                              size={16}
                              className={`mt-0.5 flex-none ${cubierta ? "text-[var(--success)]" : "text-[var(--warning)]"}`}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 [overflow-wrap:anywhere]">
                              <strong>{item.code} · {item.title}</strong>
                              <p className="muted-small m-0">
                                {cubierta ? item.case_ids.map((id) => titulos.get(id) ?? `Caso ${id}`).join(" · ") : "Sin prueba"}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              </>
            )}
          </>
        )}
    </section>
  );
}

export function SelectorRequisitos({ consulta, codigos, cambiar, guardando }: {
  consulta: ConsultaCobertura;
  codigos: string[];
  cambiar: (codigo: string, marcado: boolean) => void;
  guardando: boolean;
}) {
  return (
    <fieldset disabled={guardando} className="m-0 min-w-0 rounded-xl border border-[var(--line)] px-3 pb-2">
      <legend className="px-1 text-sm font-semibold">Requisitos que comprueba</legend>
      {consulta.isPending ? <p className="muted-small m-0" role="status">Cargando requisitos…</p>
        : consulta.isError ? <p className="form-error m-0" role="alert">No se pudieron cargar los requisitos.</p>
        : consulta.data?.items.length ? (
          <div className="grid">
            {consulta.data.items.map((item) => (
              <label key={item.code} className="flex min-h-11 min-w-0 items-center gap-2 py-1">
                <input
                  type="checkbox"
                  className="h-4 w-4 flex-none !p-0 accent-[var(--primary)]"
                  checked={codigos.includes(item.code)}
                  onChange={(e) => cambiar(item.code, e.target.checked)}
                />
                <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{item.code} · {item.title}</span>
              </label>
            ))}
          </div>
        ) : <p className="muted-small m-0">No hay requisitos para enlazar.</p>}
    </fieldset>
  );
}
