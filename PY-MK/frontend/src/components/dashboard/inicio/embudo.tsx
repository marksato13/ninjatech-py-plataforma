import Link from "next/link";
import {
  ArrowUpRight, Building2, FolderKanban, Inbox, Rocket, ShieldCheck, Target, Ticket, TriangleAlert,
  type LucideIcon,
} from "lucide-react";

import { DASHBOARD_LINKS, isActiveClient, isOpenProject } from "@/lib/dashboard-filters";
import type { Modo } from "@/lib/modo";

import { isNew, isOpenLead, type Source } from "./gestion";
import type { Management } from "./use-management";
import styles from "./inicio.module.css";

type Stage = {
  title: string;
  icon: LucideIcon;
  href: string;
  count?: number;
  detail: string;
  tone?: "danger" | "warning" | "success" | "violeta";
};

export function filteredLink(section: keyof typeof DASHBOARD_LINKS, scope: Modo, mode: Modo) {
  const link = DASHBOARD_LINKS[section];
  return mode === "todo" && scope !== mode ? `${link}&line=${scope}` : link;
}

/** Cada indicador conserva el estado de su propia consulta. */
export function Embudo({ board, mode }: { board: Management; mode: Modo }) {
  const { requests, leads, clients, projects, tickets, dev, sec, scope } = board;
  const stages: Stage[] = [];
  function add<T>(source: Source<T[]>, title: string, icon: LucideIcon, href: string,
    summarize: (data: T[]) => Pick<Stage, "count" | "detail" | "tone">) {
    if (!source) return;
    const result = source.data ? summarize(source.data)
      : { detail: source.error ? "No se pudo cargar" : "Cargando…" };
    stages.push({ title, icon, href, ...result });
  }

  add(requests, "Solicitudes de servicio", Inbox, filteredLink("requests", scope, mode), (data) => ({
    count: data.length, detail: `${data.filter(isNew).length} por revisar`,
  }));
  add(leads, "Leads abiertos", Target, filteredLink("leads", scope, mode), (data) => ({
    count: data.filter(isOpenLead).length, detail: `${data.filter(isNew).length} sin contactar`,
  }));
  add(clients, "Clientes activos", Building2, filteredLink("clients", scope, mode), (data) => ({
    count: data.filter(isActiveClient).length, detail: `${data.length} en total`,
  }));
  add(projects, "Proyectos en curso", FolderKanban, filteredLink("projects", scope, mode), (data) => ({
    count: data.filter(isOpenProject).length, detail: `${data.filter((p) => p.status === "paused").length} en pausa`,
  }));
  add(tickets, "Tickets abiertos", Ticket, filteredLink("tickets", scope, mode), (data) => ({
    count: data.length, detail: `${data.filter((t) => !t.assigned_to).length} sin asignar`,
  }));

  if (!requests && !leads && !clients) {
    add(dev?.deployments ?? null, "Despliegues", Rocket, "/dashboard/despliegues", (data) => ({
      count: data.length, detail: `${data.filter((d) => d.result === "fallido").length} fallidos`, tone: "violeta",
    }));
    add(sec?.reviews ?? null, "Revisiones abiertas", ShieldCheck, "/dashboard/security-reviews", (data) => ({
      count: data.length, detail: `${data.filter((r) => r.status === "scheduled").length} programadas`,
    }));
    add(sec?.risks ?? null, "Riesgos altos", TriangleAlert, "/dashboard/risks?ver=altos", (data) => ({
      count: data.length, detail: "Altos o críticos abiertos", tone: data.length ? "danger" : "success",
    }));
  }
  const shortcuts = board.salesLinks.length ? (
    <nav className={styles.salesLinks} aria-label="Accesos de Comercial">
      {board.salesLinks.map(({ href, label }) => (
        <Link href={href} key={href}>{label}<ArrowUpRight size={14} aria-hidden="true" /></Link>
      ))}
    </nav>
  ) : null;
  // Los indicadores ya llevan a cada módulo y el menú está al lado: la fila solo hace falta sin ellos.
  if (!stages.length) return shortcuts;
  return (
    <>
      <section aria-label="Indicadores de la vista">
        <ul className={styles.stages}>
          {stages.map(({ title, icon: Icon, href, count, detail, tone }) => (
            <li key={href}>
              <Link href={href} className={styles.stageLink}>
                <span className={styles.stageLabel}>
                  <Icon size={16} aria-hidden="true" style={{ color: `var(--${tone ?? "primary"})` }} />
                  {title}
                  <ArrowUpRight size={14} aria-hidden="true" className={styles.stageArrow} />
                </span>
                <strong className={styles.stageValue}>{count ?? "—"}</strong>
                <span className={styles.stageDetail}>{detail}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
