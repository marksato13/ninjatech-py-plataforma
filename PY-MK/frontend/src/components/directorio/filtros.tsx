import { useRef, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";

import { NOMBRE_MODO, useModo } from "@/lib/modo";

import d from "./directorio.module.css";
import { availLabel, DISPONIBILIDADES } from "./ficha";
import type { Filtros } from "./use-filtros";

export function FiltrosDirectorio({ filtros, total }: { filtros: Filtros; total: number }) {
  const { avail, seniority, area, skills, busqueda, buscador, seniorityOptions, areaOptions, skillOptions, filtered, activos } = filtros;
  const [abiertos, setAbiertos] = useState(false);
  const skillSelect = useRef<HTMLSelectElement>(null);
  const modo = useModo();
  const remainingSkills = skillOptions.filter((skill) => !skills.includes(skill));
  const elegidos = [
    { nombre: "Disponibilidad", valor: avail && availLabel(avail), quitar: () => filtros.setAvail("") },
    { nombre: "Seniority", valor: seniority, quitar: () => filtros.setSeniority("") },
    { nombre: "Área", valor: area, quitar: () => filtros.setArea("") },
  ].filter((filtro) => filtro.valor);

  return (
    <div className={d.barra} role="search" aria-label="Filtrar carnalitos">
      <div className={d.fila}>
        <label className={d.busqueda}>
          <span className="solo-lectores">Buscar por nombre, correo, cargo o área</span>
          <Search size={16} aria-hidden="true" />
          <input
            ref={buscador}
            className={d.control}
            type="search"
            value={busqueda}
            onChange={(e) => filtros.setBusqueda(e.target.value)}
            placeholder="Buscar nombre, correo o cargo"
            autoComplete="off"
          />
        </label>
        <button
          type="button"
          className={d.alternar}
          aria-expanded={abiertos}
          aria-controls="carnalitos-selectores"
          onClick={() => setAbiertos((v) => !v)}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          Filtros{activos > 0 ? ` (${activos})` : ""}
        </button>
        <div id="carnalitos-selectores" className={d.selectores} data-abierto={abiertos}>
          <select className={d.control} aria-label="Disponibilidad" value={avail} onChange={(e) => filtros.setAvail(e.target.value)}>
            <option value="">Disponibilidad</option>
            {DISPONIBILIDADES.map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
          </select>
          <select className={d.control} aria-label="Seniority" value={seniority} onChange={(e) => filtros.setSeniority(e.target.value)} disabled={seniorityOptions.length === 0}>
            <option value="">Seniority</option>
            {seniorityOptions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className={d.control} aria-label="Área" value={area} onChange={(e) => filtros.setArea(e.target.value)} disabled={areaOptions.length === 0}>
            <option value="">Área</option>
            {areaOptions.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select
            id="collaborator-skill-filter"
            name="skill"
            className={d.control}
            aria-label="Añadir skill al filtro"
            ref={skillSelect}
            value=""
            disabled={remainingSkills.length === 0}
            onChange={(e) => {
              const skill = e.target.value;
              if (skill) filtros.setSkills((current) => [...current, skill]);
            }}
          >
            <option value="">{remainingSkills.length > 0 ? "Skill" : "Sin skills aprobadas"}</option>
            {remainingSkills.map((skill) => <option key={skill} value={skill}>{skill}</option>)}
          </select>
        </div>
      </div>

      <div className={d.estado}>
        {activos > 0 ? (
          <ul className={d.chips} aria-label="Filtros activos">
            {elegidos.map(({ nombre, valor, quitar }) => (
              <li key={nombre}><button type="button" className={d.chip} aria-label={`Quitar filtro ${nombre.toLowerCase()} ${valor}`} onClick={() => { quitar(); buscador.current?.focus(); }}>
                <span>{nombre}</span>{valor}<X size={14} aria-hidden="true" />
              </button></li>
            ))}
            {skills.map((skill) => (
              <li key={skill}><button type="button" className={d.chip} aria-label={`Quitar skill ${skill}`} onClick={() => {
                filtros.setSkills((current) => current.filter((selected) => selected !== skill));
                skillSelect.current?.focus();
              }}>
                <span>Skill</span><b translate="no">{skill}</b><X size={14} aria-hidden="true" />
              </button></li>
            ))}
            <li><button type="button" className={d.limpiar} onClick={filtros.limpiar}>Limpiar</button></li>
          </ul>
        ) : modo !== "todo" ? (
          <p className={d.nota}>El directorio muestra a todo el equipo: el modo {NOMBRE_MODO[modo]} no lo filtra.</p>
        ) : <span />}
        <p className={d.contador} aria-live="polite">
          {filtros.hayFiltros ? `${filtered.length} de ` : ""}{total} {total === 1 ? "carnalito" : "carnalitos"}
        </p>
      </div>
    </div>
  );
}
