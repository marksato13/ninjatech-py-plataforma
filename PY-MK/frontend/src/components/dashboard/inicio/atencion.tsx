import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Award, CalendarClock, ClipboardList, Inbox, ShieldAlert, Ticket, UserPlus, type LucideIcon } from "lucide-react";

import { getSeverityLabel } from "@/lib/labels";
import type { Modo } from "@/lib/modo";

import { filteredLink } from "./embudo";
import { haceCuanto } from "./formato";
import { deliveryDates, isUrgent, score, shortDate, workNotice } from "./gestion";
import type { Management } from "./use-management";
import styles from "./inicio.module.css";

type Priority = {
  id: string;
  icon: LucideIcon;
  title: string;
  detail?: string | null;
  when?: string | null;
  date?: string;
  href?: string;
  rank: number;
};

export function priorities(board: Management, mode: Modo, today: number) {
  const items: Priority[] = [];
  for (const s of board.requests?.data ?? []) {
    if (s.status !== "NEW") continue;
    items.push({
      id: `request-${s.id}`, icon: Inbox, rank: 3,
      title: `Revisar la solicitud de servicio de ${s.requester_name}`,
      detail: s.message || s.requester_email, when: s.created_at, href: `${filteredLink("requests", board.scope, mode)}&request=${s.id}`,
    });
  }
  for (const lead of board.leads?.data ?? []) {
    if (lead.status !== "NEW") continue;
    items.push({
      id: `lead-${lead.id}`, icon: UserPlus, rank: 3,
      title: `Contactar a ${lead.contact_name}`, detail: lead.company_name || lead.email,
      when: lead.created_at, href: filteredLink("leads", board.scope, mode).replace("status=open", "status=NEW"),
    });
  }
  for (const t of board.tickets?.data ?? []) {
    if (t.assigned_to && !isUrgent(t)) continue;
    items.push({
      id: `ticket-${t.id}`, icon: Ticket, rank: t.priority === "critical" ? 0 : isUrgent(t) ? 1 : 2,
      title: `${t.assigned_to ? "Revisar" : "Asignar"} el ticket #${t.id} · ${t.title}`,
      detail: `Prioridad ${getSeverityLabel(t.priority).toLowerCase()}`, when: t.opened_at ?? t.created_at,
      href: `${filteredLink("tickets", board.scope, mode)}&ticket=${t.id}`,
    });
  }
  for (const { project, day } of deliveryDates(board.projects?.data ?? [], today).overdue) {
    items.push({
      id: `project-${project.id}`, icon: CalendarClock, rank: 1,
      title: project.name, detail: "Entrega vencida", date: shortDate(day), when: project.end_date,
      href: `/dashboard/projects/${project.id}`,
    });
  }
  for (const risk of board.sec?.risks?.data ?? []) {
    const critical = score(risk) >= 20;
    items.push({
      id: `risk-${risk.id}`, icon: ShieldAlert, rank: critical ? 0 : 1,
      title: risk.title, detail: `Riesgo ${critical ? "crítico" : "alto"} · ${score(risk)}`,
      when: risk.created_at, href: `/dashboard/risks?riesgo=${risk.id}`,
    });
  }
  for (const alert of board.alerts?.data ?? []) {
    const notice = workNotice(alert, board.training);
    if (notice) {
      items.push({
        id: `${notice.kind}-${alert.entity_id}`,
        icon: notice.kind === "certification" ? Award : notice.kind === "quote" ? CalendarClock : ClipboardList,
        title: alert.message, detail: notice.label, href: notice.href, when: alert.created_at, rank: 2,
      });
      continue;
    }
    items.push({
      id: `alert-${alert.type}-${alert.entity_type}-${alert.entity_id}`, icon: AlertTriangle,
      title: alert.message, detail: alert.type?.startsWith("device_eol_") ? "Fin de vida del modelo" :
        alert.type === "warranty_expired" ? "Garantía de dispositivo" : "Alerta de telemetría",
      when: alert.created_at,
      rank: alert.severity === "critical" ? 0 : alert.severity === "high" ? 1 : 2,
    });
  }
  return items.sort((a, b) => a.rank - b.rank || (a.when ?? "").localeCompare(b.when ?? ""));
}

const LIMIT = 5;

export function Atencion({ board, mode, today }: { board: Management; mode: Modo; today: number }) {
  const [expanded, setExpanded] = useState(false);
  const sources = [board.requests, board.leads, board.tickets, board.projects, board.sec?.risks, board.alerts];
  if (!sources.some(Boolean)) return null;
  const failed = sources.some((source) => source?.error);
  const loading = sources.some((source) => source && !source.error && !source.data);
  const items = priorities(board, mode, today);
  return (
    <section className={styles.card} aria-labelledby="atencion-titulo">
      <div className={styles.cardHead}>
        <h2 id="atencion-titulo" className={styles.cardTitle}>Requiere tu atención</h2>
        {!failed && !loading ? <span className={styles.cardMeta}>{items.length} {items.length === 1 ? "pendiente" : "pendientes"}</span> : null}
      </div>
      {failed ? <p className={styles.error} role="status">No se pudo completar la lista. Vuelve a cargar la vista.</p> : null}
      {loading ? <p className={styles.empty} role="status">Cargando pendientes…</p> : null}
      {!failed && !loading && !items.length ? (
        <p className={styles.empty}>No hay pendientes en esta vista.</p>
      ) : null}
      <ul className={styles.list}>
        {(expanded ? items : items.slice(0, LIMIT)).map(({ id, icon: Icon, title, detail, when, date, href, rank }) => {
          const content = (
            <>
              <span className={`${styles.itemIcon} ${rank === 0 ? styles.itemIconDanger : rank < 3 ? styles.itemIconWarn : ""}`}>
                <Icon size={16} aria-hidden="true" />
              </span>
              <span className={styles.itemBody}>
                <span className={styles.itemTitle}>{title}</span>
                {detail ? <span className={styles.itemSub}>{detail}</span> : null}
              </span>
              <span className={styles.itemWhen}>{date ?? haceCuanto(when)}</span>
            </>
          );
          return (
            <li key={id}>
              {href ? <Link href={href} className={styles.item}>{content}</Link> : <div className={styles.item}>{content}</div>}
            </li>
          );
        })}
      </ul>
      {items.length > LIMIT ? (
        <button type="button" className={styles.showData} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Ver menos pendientes" : `Ver ${items.length - LIMIT} más`}
        </button>
      ) : null}
    </section>
  );
}
