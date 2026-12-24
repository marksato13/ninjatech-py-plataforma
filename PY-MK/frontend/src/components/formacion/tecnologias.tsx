"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchX } from "lucide-react";

import { CATEGORIAS_MARCA, MARCAS, normalizarMarca, type Marca } from "@/lib/marcas";
import { FICHAS, TECHNOLOGY_LINES, isTechnologyLine, type TechnologyLine } from "@/lib/tecnologias-info";
import { EmptyState } from "@/components/ui/empty-state";
import { MarcaIcono } from "@/components/ui/marca-icono";

import s from "./formacion.module.css";
import { TechnologyPanel } from "./tecnologia-panel";

const LINE_FILTERS = [null, ...Object.keys(TECHNOLOGY_LINES).filter(isTechnologyLine)];

/**
 * Tecnologías que dominamos: el mapa de marcas, normas y servicios con que
 * trabaja el equipo, por categoría. Sirve para declarar skills con el mismo
 * nombre y para que un comercial vea de un vistazo qué cubre Ninja Tech.
 */
export function Tecnologias() {
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<{ brand: Marca; category: string } | null>(null);
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const requestedLine = params.get("linea");
  const line = isTechnologyLine(requestedLine) ? requestedLine : null;
  const filtro = normalizarMarca(q);

  function selectLine(value: TechnologyLine | null) {
    if (value === line && requestedLine === line) return;
    const next = new URLSearchParams(params.toString());
    if (value) next.set("linea", value);
    else next.delete("linea");
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  }

  const grupos = useMemo(
    () =>
      CATEGORIAS_MARCA.map((c) => ({
        ...c,
        marcas: MARCAS.filter(
          (m) =>
            m.categoria === c.id &&
            (!line || FICHAS[m.slug]?.lineas.includes(line)) &&
            (!filtro ||
              normalizarMarca(m.nombre).includes(filtro) ||
              (m.aliases ?? []).some((a) => normalizarMarca(a).includes(filtro))),
        ),
      })).filter((g) => g.marcas.length > 0),
    [filtro, line],
  );

  return (
    <div className="page-stack">
      <div className={s.toolbar}>
        <p className={s.intro}>
          Lo que el equipo usa en proyectos y laboratorios. Al declarar una skill, usa el mismo nombre y su logo aparecerá
          en tu perfil y en la matriz del equipo.
        </p>
        <input
          type="search"
          name="tecnologia"
          autoComplete="off"
          className={`input ${s.buscar}`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar: FortiGate, ISO 27001…"
          aria-label="Buscar tecnología"
        />
      </div>

      <div className={s.lineChips} role="group" aria-label="Filtrar por línea">
        {LINE_FILTERS.map((value) => (
          <button
            key={value ?? "todas"}
            className={s.lineFilter}
            type="button"
            aria-pressed={line === value}
            onClick={() => selectLine(value)}
          >
            {value ? TECHNOLOGY_LINES[value] : "Todas"}
          </button>
        ))}
      </div>

      {grupos.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No se encontraron tecnologías"
          description={line ? "Elige otra línea o revisa la búsqueda." : "Prueba con la marca o con el protocolo."}
        />
      ) : null}

      {grupos.map((g) => (
        <section key={g.id} className={`panel ${s.grupo}`} aria-labelledby={`tec-${g.id}`}>
          <h3 id={`tec-${g.id}`} className={s.grupoTitulo}>
            {g.titulo} <small>{g.marcas.length}</small>
          </h3>
          <ul className={s.logos}>
            {g.marcas.map((m) => (
              <li key={m.slug}>
                <button
                  type="button"
                  className={s.logo}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setSelected({ brand: m, category: g.titulo });
                  }}
                >
                  <MarcaIcono nombre={m.nombre} marca={m} size={24} decorativo />
                  <span translate="no">{m.nombre}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className={s.creditos}>
        Logos de Simple Icons (CC0) y Devicon (MIT); normas y servicios con iconos de Lucide. Cada marca pertenece a su
        dueño y aparece solo para indicar con qué tecnología trabajamos.
      </p>
      {selected ? <TechnologyPanel {...selected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}
