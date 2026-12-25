"use client";

import Link from "next/link";
import { Building2, Layers, Plus } from "lucide-react";
import { useCommercialAccess } from "@/components/commercial/access";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconContainer } from "@/components/ui/icon-container";
import { Skeleton } from "@/components/ui/skeleton";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { DialogoElegir, DialogoPosible, DialogoSolucion } from "@/components/soluciones/dialogos";
import { getClients, getProjects, getSolutions, type Solucion } from "@/lib/api";
import { QK } from "@/lib/query-keys";

const ESTADO_PROYECTO: Record<string, string> = { planning: "planificación", active: "activo", paused: "en pausa", completed: "terminado" };
const ESTADO_LEAD: Record<string, string> = {
  NEW: "nuevo", CONTACTED: "contactado", QUALIFIED: "calificado", PROPOSAL: "con propuesta",
  CLOSED_WON: "ya es cliente", CLOSED_LOST: "no contrató", CLOSED: "cerrado",
};

type Dialogo = { tipo: "nueva" } | { tipo: "editar" | "elegir" | "posible"; s: Solucion } | null;

function TarjetaSolucion({ s, abrir }: { s: Solucion; abrir: (d: Dialogo) => void }) {
  const { canRead, canWrite } = useCommercialAccess();
  const edit = canWrite("solutions");
  const link = edit && canRead("projects") && canRead("leads");
  const prospect = edit && canWrite("leads");
  return (
    <article className="card">
      <div className="card-header flex-wrap">
        <IconContainer icon={Layers} />
        <div className="min-w-0 flex-1">
          <h3 className="break-words">{s.name}{s.is_active ? "" : " (ya no se ofrece)"}</h3>
          {s.description ? <p className="muted-small break-words">{s.description}</p> : null}
        </div>
        {edit && <button className="button button-ghost" type="button" aria-label={`Editar ${s.name}`} onClick={() => abrir({ tipo: "editar", s })}>Editar</button>}
      </div>
      {(canRead("projects") || canRead("leads")) && <div className="grid gap-4 sm:grid-cols-2">
        {canRead("projects") && <section className="min-w-0">
          <h4>Proyectos ({s.projects.length})</h4>
          <ul className="m-0 grid list-none gap-1 p-0">
            {s.projects.map((p) => (
              <li key={p.id} className="min-w-0 break-words">
                <Link className="underline" href={`/dashboard/projects/${p.id}`}>{p.name}</Link>
                <span className="muted-small"> {canRead("clients") && `${p.client_name ?? "Sin cliente"}, `}{ESTADO_PROYECTO[p.status] ?? p.status}</span>
              </li>
            ))}
          </ul>
        </section>}
        {canRead("leads") && <section className="min-w-0">
          <h4>Posibles clientes ({s.prospects.length})</h4>
          <ul className="m-0 grid list-none gap-1 p-0">
            {s.prospects.map((l) => (
              <li key={l.id} className="min-w-0 break-words">
                {l.company_name ?? l.contact_name}
                <span className="muted-small"> {l.company_name ? `${l.contact_name}, ` : ""}{ESTADO_LEAD[l.status] ?? l.status}</span>
              </li>
            ))}
          </ul>
        </section>}
      </div>}
      {(link || prospect) && <div className="card-actions">
        {link && <button className="button button-secondary" type="button" aria-label={`Relacionar con ${s.name}`} onClick={() => abrir({ tipo: "elegir", s })}>Relacionar</button>}
        {prospect && <button className="button button-secondary" type="button" onClick={() => abrir({ tipo: "posible", s })}>Registrar posible cliente</button>}
      </div>}
    </article>
  );
}

function PorEmpresa({ soluciones, query }: { soluciones: Solucion[]; query: string }) {
  const proyectos = useQuery({ queryKey: QK.projects(), queryFn: getProjects });
  const clientes = useQuery({ queryKey: QK.clients(), queryFn: getClients });
  if (proyectos.isError || clientes.isError) return <p role="alert">No se pudieron cargar las empresas.</p>;
  if (!proyectos.data || !clientes.data) return <Skeleton label="Cargando soluciones" />;
  const projects = proyectos.data;
  const byProject = new Map<number, string[]>();
  for (const solution of soluciones) {
    for (const project of solution.projects) {
      const names = byProject.get(project.id) ?? [];
      names.push(solution.name);
      byProject.set(project.id, names);
    }
  }
  const de = (id: number) => byProject.get(id)?.join(", ") ?? "";
  const grupos = [
    ...clientes.data.map((c) => ({ id: c.id as number | null, nombre: c.company_name })),
    { id: null, nombre: "Sin cliente" },
  ].map((g) => ({ ...g, ps: projects.filter((p) => (p.client_id ?? null) === g.id
    && [g.nombre, p.name, de(p.id)].some((text) => text.toLocaleLowerCase("es").includes(query))) }))
    .filter((g) => g.ps.length);
  if (!grupos.length) return <p role="status" className="muted-small">{query ? "Sin coincidencias." : "Todavía no hay proyectos."}</p>;
  return (
    <div className="grid gap-4">
      {grupos.map((g) => (
        <article className="panel" key={g.id ?? "sin"}>
          <div className="panel-head flex-wrap">
            <h3 className="inline-meta"><Building2 size={16} aria-hidden="true" />{g.nombre}</h3>
            <span className="muted-small">Proyectos: {g.ps.length}</span>
          </div>
          <ul className="m-0 grid list-none gap-1 p-0">
            {g.ps.map((p) => (
              <li key={p.id} className="min-w-0 break-words">
                <Link className="underline" href={`/dashboard/projects/${p.id}`}>{p.name}</Link>
                <span className="muted-small"> {ESTADO_PROYECTO[p.status] ?? p.status}{de(p.id) ? `, ${de(p.id)}` : ""}</span>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}

export default function SolucionesPage() {
  const { canRead, canWrite } = useCommercialAccess();
  const edit = canWrite("solutions");
  const companies = canRead("projects") && canRead("clients");
  const q = useQuery({ queryKey: QK.solutions(), queryFn: getSolutions });
  const [query, setQuery] = useState("");
  const [availability, setAvailability] = useState("all");
  const search = query.trim().toLocaleLowerCase("es");
  const filtered = q.data?.filter((s) =>
    (availability === "all" || (availability === "active" ? s.is_active : !s.is_active))
    && [s.name, s.description].some((text) => text?.toLocaleLowerCase("es").includes(search)));
  const [vista, setVista] = useState<"solucion" | "empresa">("solucion");
  const [dialogo, setDialogo] = useState<Dialogo>(null);
  const byCompany = companies && vista === "empresa";
  const cerrar = () => setDialogo(null);
  return (
    <section className="page-stack">
      <div className="section-heading">
        <div className="min-w-0">
          <h2>Soluciones</h2>
          <p className="muted-small">Consulta qué ofrece el equipo y qué necesidades cubre.</p>
        </div>
        {edit && <Button onClick={() => setDialogo({ tipo: "nueva" })}><Plus size={18} aria-hidden="true" />Nueva solución</Button>}
      </div>
      {companies && (
        <div className="tab-list" role="group" aria-label="Agrupar proyectos">
          {([["solucion", "Por solución"], ["empresa", "Por empresa"]] as const).map(([v, t]) => (
            <button key={v} type="button" className={`tab ${vista === v ? "tab-active" : ""}`} aria-pressed={vista === v}
              onClick={() => { setVista(v); setQuery(""); }}>{t}</button>
          ))}
        </div>
      )}
      <div className="filter-bar">
        <label className="form-field">{byCompany ? "Buscar empresa, proyecto o solución" : "Buscar solución"}
          <input type="search" value={query} placeholder={byCompany ? "Empresa, proyecto o solución" : "Nombre o descripción"}
            onChange={(e) => setQuery(e.target.value)} />
        </label>
        {!byCompany && <label className="form-field">Disponibilidad
          <select value={availability} onChange={(e) => setAvailability(e.target.value)}>
            <option value="all">Todas</option><option value="active">En oferta</option><option value="inactive">Retiradas</option>
          </select>
        </label>}
        {(query || (!byCompany && availability !== "all")) &&
          <Button variant="link" onClick={() => { setQuery(""); setAvailability("all"); }}>Quitar filtros</Button>}
      </div>
      {q.isError ? <EmptyState icon={Layers} title="No se pudieron cargar las soluciones"
          action={{ label: "Reintentar", onClick: () => void q.refetch() }} />
        : !q.data ? <Skeleton label="Cargando soluciones" />
        : byCompany ? <PorEmpresa soluciones={q.data} query={search} />
        : filtered?.length ? filtered.map((s) => <TarjetaSolucion key={s.id} s={s} abrir={setDialogo} />)
        : <EmptyState icon={Layers} title={q.data.length ? "Ninguna solución coincide con los filtros" : "Aún no hay soluciones"} />}
      {edit && dialogo?.tipo === "nueva" && <DialogoSolucion onClose={cerrar} />}
      {edit && dialogo?.tipo === "editar" && <DialogoSolucion solucion={dialogo.s} onClose={cerrar} />}
      {edit && canRead("projects") && canRead("leads") && dialogo?.tipo === "elegir" &&
        <DialogoElegir solucion={dialogo.s} onClose={cerrar} />}
      {edit && canWrite("leads") && dialogo?.tipo === "posible" && <DialogoPosible solucion={dialogo.s} onClose={cerrar} />}
    </section>
  );
}
