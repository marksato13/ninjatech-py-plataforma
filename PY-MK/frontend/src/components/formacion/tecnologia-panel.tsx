"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Code, Eye, EyeOff, ExternalLink, Plug, Puzzle } from "lucide-react";

import { MarcaIcono } from "@/components/ui/marca-icono";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/query-state";
import { notifySuccess, notifyWarning } from "@/lib/alerts";
import { getPlanes } from "@/lib/api";
import { normalizarMarca, type Marca } from "@/lib/marcas";
import { QK } from "@/lib/query-keys";
import { FICHAS, TECHNOLOGY_LINES, type FichaTecnologia } from "@/lib/tecnologias-info";

import s from "./formacion.module.css";

const MISSING = "Por completar";

const AI_TYPES = {
  skill: { label: "Skill", Icon: Code, color: s.skillBadge },
  mcp: { label: "MCP", Icon: Plug, color: s.mcpBadge },
  plugin: { label: "Plugin", Icon: Puzzle, color: s.pluginBadge },
};

function ExternalResource({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a className={s.detailLink} href={url} target="_blank" rel="noopener noreferrer">
      <span>{children}</span>
      <ExternalLink size={16} aria-hidden="true" />
    </a>
  );
}

function DetailList({ children }: { children?: ReactNode[] }) {
  return children?.length ? <ul className={s.detailList}>{children}</ul> : <p>{MISSING}</p>;
}

async function copyCommand(command: string) {
  try {
    await navigator.clipboard.writeText(command);
    notifySuccess("Comando copiado");
  } catch {
    notifyWarning("No se pudo copiar", "Selecciona el comando y cópialo manualmente.");
  }
}

function AiResources({ entries }: { entries?: FichaTecnologia["ia"] }) {
  const [visible, setVisible] = useState(false);
  const contentId = useId();
  const Icon = visible ? EyeOff : Eye;

  return (
    <section className={s.detailSection}>
      <h4>
        <button
          type="button"
          className={s.detailButton}
          aria-expanded={visible}
          aria-controls={contentId}
          onClick={() => setVisible((value) => !value)}
        >
          <Icon size={18} aria-hidden="true" /> Acelerar con IA
        </button>
      </h4>
      <p>Úsalas cuando ya sepas cómo funciona la herramienta: aceleran el trabajo, no lo sustituyen</p>
      <div id={contentId} hidden={!visible}>
        {visible ? (
          <DetailList>
            {entries?.map((entry) => {
              const { label, Icon, color } = AI_TYPES[entry.tipo];
              return (
                <li key={`${entry.tipo}:${entry.nombre}:${entry.fuente}`} className={s.aiResource}>
                  <div className={s.detailRow}>
                    <span className={`${s.detailBadge} ${color}`}>
                      <Icon size={14} aria-hidden="true" /> {label}
                    </span>
                    <strong translate="no">{entry.nombre}</strong>
                  </div>
                  {entry.fuente ? (
                    <ExternalResource url={entry.fuente}>Fuente · {new URL(entry.fuente).hostname}</ExternalResource>
                  ) : <p>Fuente · {MISSING}</p>}
                  {entry.instalar ? (
                    <div className={s.command}>
                      <pre translate="no"><code>{entry.instalar}</code></pre>
                      <button
                        type="button"
                        className={s.detailButton}
                        aria-label={`Copiar comando de ${entry.nombre}`}
                        onClick={() => void copyCommand(entry.instalar)}
                      >
                        Copiar
                      </button>
                    </div>
                  ) : <p>Comando · {MISSING}</p>}
                </li>
              );
            })}
          </DetailList>
        ) : null}
      </div>
    </section>
  );
}

function RelatedPlans({ brand, sheet }: { brand: Marca; sheet?: FichaTecnologia }) {
  const plans = useQuery({ queryKey: QK.studyPlans(), queryFn: () => getPlanes() });
  const terms = [brand.nombre, ...(brand.aliases ?? []), ...(sheet?.certificaciones.map((cert) => cert.emisor) ?? [])]
    .map(normalizarMarca)
    .filter(Boolean);
  const related = plans.data?.filter((plan) =>
    [plan.vendor, plan.name, plan.target_certification].some((field) => {
      if (!field) return false;
      const normalized = ` ${normalizarMarca(field)} `;
      return terms.some((term) => normalized.includes(` ${term} `));
    }),
  );

  return (
    <div className={s.detailSection}>
      <h5>Rutas de NinjaTech relacionadas</h5>
      {plans.isPending ? <p role="status">Cargando rutas…</p> : plans.isError && !plans.data ? (
        <ErrorState onRetry={() => void plans.refetch()} retrying={plans.isFetching}>No se pudieron cargar las rutas.</ErrorState>
      ) : (
        <DetailList>
          {related?.map((plan) => (
            <li key={plan.slug}>
              <Link
                className={s.detailLink}
                prefetch={false}
                scroll={false}
                href={`/dashboard/formacion?tab=rutas&ruta=${encodeURIComponent(plan.slug)}`}
              >
                {plan.name}
              </Link>
            </li>
          ))}
        </DetailList>
      )}
    </div>
  );
}

export function TechnologyPanel({ brand, category, onClose }: { brand: Marca; category: string; onClose: () => void }) {
  const sheet = FICHAS[brand.slug];

  return (
    <Modal
      isOpen
      onClose={onClose}
      focusTitle
      backdropClassName={s.drawerBackdrop}
      title={
        <span className={s.drawerTitle} translate="no">
          <MarcaIcono marca={brand} nombre={brand.nombre} size={32} decorativo />
          {brand.nombre}
        </span>
      }
    >
      <div className={s.drawerMeta}>
        <p>{category}</p>
        {sheet?.lineas.length ? (
          <ul className={s.lineChips} aria-label="Líneas">
            {sheet.lineas.map((line) => <li className={s.detailBadge} key={line}>{TECHNOLOGY_LINES[line]}</li>)}
          </ul>
        ) : <p>Líneas · {MISSING}</p>}
      </div>

      <section className={s.detailSection}>
        <h4>Qué es</h4>
        <p>{sheet?.descripcion || MISSING}</p>
      </section>

      <section className={s.detailSection}>
        <h4>Enlaces principales</h4>
        <ul className={s.detailList}>
          <li>
            {sheet?.oficial ? <ExternalResource url={sheet.oficial}>Sitio oficial</ExternalResource> : <p>Sitio oficial · {MISSING}</p>}
          </li>
          <li>
            {sheet?.documentacion ? (
              <ExternalResource url={sheet.documentacion}>Documentación</ExternalResource>
            ) : <p>Documentación · {MISSING}</p>}
          </li>
        </ul>
      </section>

      <section className={s.detailSection}>
        <h4>Dónde aprender</h4>
        <DetailList>
          {sheet?.aprender.map((resource) => (
            <li key={resource.url} className={s.detailRow}>
              <ExternalResource url={resource.url}>{resource.titulo}</ExternalResource>
              <span className={s.detailBadge}>{resource.gratis ? "Gratis" : "De pago"}</span>
            </li>
          ))}
        </DetailList>
      </section>

      <section className={s.detailSection}>
        <h4>Practicar y simular</h4>
        <DetailList>
          {sheet?.simular.map((resource) => (
            <li key={resource.url}><ExternalResource url={resource.url}>{resource.titulo}</ExternalResource></li>
          ))}
        </DetailList>
      </section>

      <section className={s.detailSection}>
        <h4>Certificaciones</h4>
        <DetailList>
          {sheet?.certificaciones.map((cert) => (
            <li key={`${cert.nombre}:${cert.url}`}>
              <ExternalResource url={cert.url}>{cert.nombre} · {cert.emisor || MISSING}</ExternalResource>
            </li>
          ))}
        </DetailList>
        <RelatedPlans brand={brand} sheet={sheet} />
      </section>

      <AiResources entries={sheet?.ia} />
    </Modal>
  );
}
