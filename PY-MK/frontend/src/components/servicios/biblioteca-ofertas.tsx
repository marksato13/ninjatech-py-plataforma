"use client";

import { useState } from "react";
import { Box, Cloud, Code2, GitFork, Layers, Package, Server, Shield, Sparkles, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { AREAS_OFERTA, OFERTAS, TIPOS_OFERTA, type Oferta } from "./ofertas";

import { PackageDiagram } from "./package-diagram";

const areaIcons = {
  Desarrollo: Code2, Infraestructura: Server, Cloud, Seguridad: Shield, "Datos e IA": Sparkles, "Operaciones y OT": Workflow,
};
const typeIcons = { Servicio: Layers, Solución: Workflow, Producto: Box, Paquete: Package };
const colorClasses = ["text-blue-600", "text-emerald-600", "text-cyan-600", "text-rose-600", "text-violet-600", "text-amber-600"];

export function BibliotecaOfertas({ onUse }: { onUse: (oferta: Oferta) => void }) {
  const [area, setArea] = useState("");
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("");
  const [selected, setSelected] = useState<Oferta | null>(null);
  const term = query.trim().toLocaleLowerCase("es");
  const offers = OFERTAS.filter((offer) =>
    (!scope || (scope === "training" ? !!offer.trainingGoal : !offer.trainingGoal)) &&
    (!area || offer.area === area) && (!type || offer.type === type) &&
    (!term || [offer.title, offer.summary, offer.trainingGoal ?? "", ...(offer.tools ?? []), ...offer.includes].some((field) => field.toLocaleLowerCase("es").includes(term))));

  return (
    <section aria-label="Biblioteca de ofertas" className="grid gap-4">
      <p className="muted-small">Elige una base y ajusta su alcance antes de incorporarla como ficha interna al catálogo.</p>
      <div className="filter-bar">
        <label className="form-field">Buscar oferta
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label className="form-field">Preparación
          <select value={scope} onChange={(event) => setScope(event.target.value)}>
            <option value="">Toda la biblioteca</option><option value="candidate">Para evaluar</option><option value="training">Metas de formación</option>
          </select>
        </label>
        <label className="form-field">Área
          <select value={area} onChange={(event) => setArea(event.target.value)}>
            <option value="">Todas las áreas</option>
            {AREAS_OFERTA.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="form-field">Tipo de oferta
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">Todos los tipos</option>
            {TIPOS_OFERTA.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <p className="muted-small" role="status">{offers.length} {offers.length === 1 ? "oferta" : "ofertas"}</p>
      {!offers.length && <div className="state-panel">Sin resultados. <Button variant="ghost" onClick={() => {
        setScope(""); setType(""); setArea(""); setQuery("");
      }}>Quitar filtros</Button></div>}
      <div className="card-grid">
        {offers.map((offer) => {
          const AreaIcon = areaIcons[offer.area];
          const TypeIcon = typeIcons[offer.type];
          return (
            <article key={offer.title} className="panel grid content-start gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <AreaIcon size={21} aria-hidden="true" className={colorClasses[AREAS_OFERTA.indexOf(offer.area)]} />
                <span className="muted-small">{offer.area}</span>
                <span className="badge inline-flex items-center gap-1"><TypeIcon size={13} aria-hidden="true" />{offer.type}</span>
              </div>
              {offer.trainingGoal && <span className="badge badge-pending">Meta de formación</span>}
              <h3>{offer.title}</h3>
              <p>{offer.summary}</p>
              <Button variant="secondary" onClick={() => setSelected(offer)} aria-label={`Ver oferta de ${offer.title}`}>Ver oferta</Button>
            </article>
          );
        })}
      </div>
      {selected && <Modal isOpen title={selected.title} onClose={() => setSelected(null)}>
        <div className="grid gap-4">
          <p>{selected.summary}</p>
          {selected.trainingGoal && <section><h4>Meta antes de ofrecerlo</h4><p>{selected.trainingGoal}</p></section>}
          {selected.parts ? <PackageDiagram title={selected.title} parts={selected.parts} example /> :
            !!selected.tools?.length && <section><h4>Herramientas sugeridas</h4><p>{selected.tools.join(" · ")}</p></section>}
          <section><h4>Qué incluye</h4>
            <ul className="list-disc pl-5">{selected.includes.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
          <section><h4>Preguntas de preventa</h4><p>{selected.qualification}</p></section>
          <section><h4>Cómo cotizar</h4><p>{selected.quote}</p></section>
          <section><h4>Cómo comprobar la entrega</h4><p>{selected.evidence}</p></section>
          {selected.repositories.length > 0 && <section><h4>Referencias públicas del ecosistema</h4>
            <ul>{selected.repositories.map((repo) => <li key={repo}>
              <a className="inline-flex items-center gap-2 underline" href={`https://github.com/marksato13/${repo}`} target="_blank" rel="noreferrer">
                <GitFork size={15} aria-hidden="true" />{repo}
              </a>
            </li>)}</ul>
          </section>}
          <div className="form-actions">
            <Button onClick={() => { onUse(selected); setSelected(null); }}>Preparar ficha interna</Button>
          </div>
        </div>
      </Modal>}
    </section>
  );
}
