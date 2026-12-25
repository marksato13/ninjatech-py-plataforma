"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, TriangleAlert, Users } from "lucide-react";

import { getTeamMatrix, type AreaCert, type CertificacionPublica, type FilaMatriz } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { EmptyState } from "@/components/ui/empty-state";
import { ConMarca } from "@/components/ui/marca-icono";

import s from "./formacion.module.css";
import { Nivel } from "./mis-skills";
import { AREAS, fecha } from "./utils";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

const ROL: Record<string, string> = { super_admin: "Super admin", admin: "Admin", collaborator: "Carnalito" };

const enArea = (c: CertificacionPublica, filtro: AreaCert | "todas") =>
  filtro === "todas" || c.area === filtro || c.area === "both";

const VIEWS = [
  { value: "person", label: "Por persona" },
  { value: "skill", label: "Por skill" },
] as const;
const SKILL_NAMES = new Intl.Collator("es");
const PEOPLE_COUNT = new Intl.NumberFormat("es");

function SkillMatrix({ people, singleFirst }: { people: FilaMatriz[]; singleFirst: boolean }) {
  const skills = new Map<string, Set<number>>();
  for (const person of people) {
    for (const { name } of person.skills) {
      const holders = skills.get(name) ?? new Set<number>();
      holders.add(person.user_id);
      skills.set(name, holders);
    }
  }

  if (skills.size === 0) {
    return <EmptyState icon={Users} title="Todavía no hay skills validadas" />;
  }

  const rows = [...skills].sort(([nameA, holdersA], [nameB, holdersB]) => {
    if (singleFirst && (holdersA.size === 1) !== (holdersB.size === 1)) {
      return holdersA.size === 1 ? -1 : 1;
    }
    return SKILL_NAMES.compare(nameA, nameB);
  });

  return (
    <div className={s.skillMatrixScroll} role="region" aria-label="Matriz por skill" tabIndex={0}>
      <table className={s.skillMatrix}>
        <caption className="sr-only">Skills validadas por carnalito</caption>
        <thead>
          <tr>
            <th scope="col">Skill</th>
            {people.map((person) => (
              <th key={person.user_id} scope="col">{person.full_name}</th>
            ))}
            <th scope="col">Personas</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, holders]) => (
            <tr key={name}>
              <th scope="row">
                {name}
                {holders.size === 1 ? (
                  <span className={s.singlePoint}>
                    <TriangleAlert size={14} aria-hidden="true" /> Punto único
                  </span>
                ) : null}
              </th>
              {people.map((person) => {
                const approved = holders.has(person.user_id);
                return (
                  <td key={person.user_id} className={approved ? s.approvedSkill : undefined}>
                    {approved ? <Check size={16} aria-hidden="true" /> : <span aria-hidden="true">—</span>}
                    <span className="sr-only">{approved ? "Validada" : "Sin validar"}</span>
                  </td>
                );
              })}
              <td className={s.peopleCount}>{PEOPLE_COUNT.format(holders.size)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Quién sabe qué: solo lo validado y vigente, que es lo que se le puede prometer a un cliente. */
export function MatrizEquipo() {
  const [filtro, setFiltro] = useState<AreaCert | "todas">("todas");
  const [view, setView] = useState<"person" | "skill">("person");
  const [singleFirst, setSingleFirst] = useState(false);
  const matriz = useQuery({ queryKey: QK.teamMatrix(), queryFn: getTeamMatrix });

  if (matriz.isLoading) return <LoadingState>Cargando el equipo…</LoadingState>;
  if (matriz.error) return <ErrorState onRetry={() => void matriz.refetch()} retrying={matriz.isFetching}>No se pudo cargar la matriz del equipo.</ErrorState>;
  const filas = matriz.data ?? [];
  if (filas.length === 0) return <EmptyState icon={Users} title="Todavía no hay equipo" description="Invita carnalitos desde Usuarios." />;

  return (
    <div className="page-stack">
      <p className={s.intro}>Solo cuenta lo validado y vigente: es lo que puedes ofrecerle a un cliente.</p>
      <div className={s.toolbar}>
        <div className={s.filtro} role="group" aria-label="Vista de la matriz">
          {VIEWS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              className={s.lineFilter}
              onClick={() => setView(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "person" ? (
          <div className="tab-list" role="tablist" aria-label="Filtrar por área">
            {[{ value: "todas" as const, label: "Todas" }, ...AREAS.filter((a) => a.value !== "both")].map((a) => (
              <button
                key={a.value}
                type="button"
                role="tab"
                aria-selected={filtro === a.value}
                className={`tab ${filtro === a.value ? "tab-active" : ""}`}
                onClick={() => setFiltro(a.value)}
              >
                {a.label}
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            aria-pressed={singleFirst}
            className={s.lineFilter}
            onClick={() => setSingleFirst((active) => !active)}
          >
            Puntos únicos primero
          </button>
        )}
      </div>
      {view === "skill" ? (
        <SkillMatrix people={filas} singleFirst={singleFirst} />
      ) : (
        <div className={s.matriz} role="table" aria-label="Capacidades del equipo">
          <div className={`${s.fila} ${s.filaHead}`} role="row">
            <span role="columnheader">Persona</span>
            <span role="columnheader">Certificaciones validadas</span>
            <span role="columnheader">Skills validadas</span>
          </div>
          {filas.map((f) => {
            const certs = f.certifications.filter((c) => enArea(c, filtro));
            return (
              <div key={f.user_id} className={s.fila} role="row">
                <div role="cell">
                  <strong>{f.full_name}</strong>
                  <p className="muted-small" style={{ margin: 0 }}>{ROL[f.role] ?? f.role}</p>
                </div>
                <div role="cell" className={s.chips}>
                  {certs.length === 0 ? <span className="muted-small">—</span> : certs.map((c) => (
                    <span
                      key={`${c.name}-${c.issued_at}`}
                      className={`${s.chip} ${c.area ? s[`area-${c.area}`] : ""}`}
                      title={`${c.issuer ?? "Emisor sin indicar"}${c.expires_at ? ` · vence ${fecha(c.expires_at)}` : ""}`}
                    >
                      {c.name}
                    </span>
                  ))}
                </div>
                <div role="cell" className={s.chips}>
                  {f.skills.length === 0 ? <span className="muted-small">—</span> : f.skills.map((k) => (
                    <span key={k.name} className={`${s.chip} ${s.chipMarca}`} style={{ gap: 8 }}>
                      <ConMarca nombre={k.name} size={14} /> <Nivel valor={k.level} />
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
