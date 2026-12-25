import Link from "next/link";
import { ArrowUpRight, Code2, ShieldCheck } from "lucide-react";

import { isOpenProject } from "@/lib/dashboard-filters";
import type { Modo } from "@/lib/modo";

import { filteredLink } from "./embudo";
import { deliveryDates, shortDate, type Source } from "./gestion";
import type { Management } from "./use-management";
import styles from "./vista-linea.module.css";

function Figure<T>({ source, label, href, count, detail }: {
  source: Source<T[]>;
  label: string;
  href: string;
  count?: (rows: T[]) => number;
  detail?: (rows: T[]) => string;
}) {
  if (!source) return null;
  const { data, error } = source;
  return (
    <Link className={styles.figure} href={href}>
      <span>{label}{data && detail ? <small>{detail(data)}</small> : null}</span>
      {data ? <strong>{count ? count(data) : data.length}</strong> : <small>{error ? "No se pudo cargar" : "Cargando…"}</small>}
      <ArrowUpRight size={14} aria-hidden="true" />
    </Link>
  );
}

function Deliveries({ dates, today }: { dates: ReturnType<typeof deliveryDates>["week"]; today: number }) {
  return (
    <ul className={styles.dates}>
      {dates.map(({ project, day }) => (
        <li key={project.id}>
          <Link href={`/dashboard/projects/${project.id}`}>
            <span>{project.name}</span>
            <time dateTime={project.end_date ?? undefined}>{day === today ? "Hoy" : shortDate(day)}</time>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function VistaDev({ dev, today, mode }: { dev: NonNullable<Management["dev"]>; today: number; mode: Modo }) {
  const dates = dev.projects?.data ? deliveryDates(dev.projects.data, today) : null;
  return (
    <section className={styles.view} aria-labelledby="vista-dev" data-linea="dev">
      <h2 id="vista-dev"><Code2 size={19} aria-hidden="true" />Ninja Dev</h2>
      <Figure source={dev.projects} label="Proyectos en curso" href={filteredLink("projects", "dev", mode)}
        count={(list) => list.filter(isOpenProject).length} />
      <Figure source={dev.deployments} label="Despliegues" href="/dashboard/despliegues"
        detail={(rows) => `${rows.filter((row) => row.result === "fallido").length} fallidos y ${rows.filter((row) => row.result === "revertido").length} revertidos`} />
      {dates ? (
        <>
          <h3>Entregas de aquí al domingo</h3>
          {dates.week.length ? <Deliveries dates={dates.week} today={today} />
            : <p>No quedan entregas programadas para esta semana.</p>}
          {dates.later.length ? (
            <details>
              <summary>Más entregas en los próximos 30 días ({dates.later.length})</summary>
              <Deliveries dates={dates.later} today={today} />
            </details>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export function VistaSec({ sec, mode }: { sec: NonNullable<Management["sec"]>; mode: Modo }) {
  return (
    <section className={styles.view} aria-labelledby="vista-sec" data-linea="sec">
      <h2 id="vista-sec"><ShieldCheck size={19} aria-hidden="true" />Ninja Sec</h2>
      <Figure source={sec.projects} label="Proyectos en curso" href={filteredLink("projects", "sec", mode)}
        count={(list) => list.filter(isOpenProject).length} />
      <Figure source={sec.reviews} label="Revisiones abiertas" href="/dashboard/security-reviews"
        detail={(rows) => rows.some((r) => r.critical_findings_count == null) ? "Sin recuento de hallazgos"
          : `${rows.reduce((n, r) => n + (r.critical_findings_count ?? 0), 0)} hallazgos críticos`} />
      <Figure source={sec.risks} label="Riesgos altos o críticos abiertos" href="/dashboard/risks?ver=altos" />
      <Figure source={sec.windows} label="Ventanas por aprobar" href="/dashboard/work-windows" />
      {sec.inventory ? (
        <Link className={styles.figure} href="/dashboard/vulnerabilities">
          <span>Vulnerabilidades<small>Consultar coincidencias por cliente</small></span>
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      ) : null}
    </section>
  );
}
