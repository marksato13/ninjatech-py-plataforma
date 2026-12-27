"use client";

import { CalendarClock, ClipboardCheck, FileSignature, FileText, ListChecks, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";

import { diaSinHora, fecha, fechaHora, hace } from "@/components/portal/etiquetas";
import s from "@/components/portal/portal.module.css";
import { diaDeLima } from "@/components/ordenes/etiquetas";
import type { Cotizacion, Orden, ProjectDocItem, SupportTicketItem, VistaAceptacion, WorkWindowItem } from "@/lib/api";

import { QueryNotice } from "./personal-chart";
import notice from "./personal.module.css";

export type Tipo = "cotizacion" | "ventana" | "orden" | "prueba" | "documento" | "ticket";

export type Pendiente = {
  clave: string;
  tipo: Tipo;
  href: string;
  texto: string;
  detalle?: string;
  /** Lo que vence o espera antes va primero dentro de su tipo. */
  cuando: string;
};

/** Primero lo que caduca o tiene hora fija; lo demás después. */
const ORDEN_TIPO: Tipo[] = ["cotizacion", "ventana", "orden", "prueba", "documento", "ticket"];

const ICONO = {
  cotizacion: FileSignature, ventana: CalendarClock, orden: ClipboardCheck,
  prueba: ListChecks, documento: FileText, ticket: MessageCircleQuestion,
} as const;

export type FuentesPendientes = {
  cotizaciones?: Cotizacion[];
  ordenes?: Orden[];
  ventanas?: WorkWindowItem[];
  pruebas?: { proyecto: { id: number; name: string }; vista: VistaAceptacion }[];
  documentos?: ProjectDocItem[];
  tickets?: SupportTicketItem[];
  nombres?: Map<number, string>;
};

const casos = (n: number) => (n === 1 ? "1 caso" : `${n} casos`);

/**
 * Lo que espera una respuesta del cliente, con datos que ya entrega la API.
 * Una fuente sin leer no aporta nada: su fallo se avisa aparte, nunca como cero.
 */
export function armarPendientes(f: FuentesPendientes, ahora = Date.now()): Pendiente[] {
  const hoy = diaDeLima();
  const items: Pendiente[] = [];
  for (const c of f.cotizaciones ?? []) {
    if (c.status !== "sent" || c.valid_until < hoy) continue;
    items.push({ clave: `cotizacion-${c.id}`, tipo: "cotizacion", href: `/portal/quotes/${c.id}`,
      texto: `Responder la cotización ${c.number}`, detalle: `Vigente hasta el ${diaSinHora(c.valid_until)}`,
      cuando: c.valid_until });
  }
  for (const v of f.ventanas ?? []) {
    const inicio = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(v.starts_at) ? v.starts_at : `${v.starts_at}Z`);
    if (v.status !== "requested" || !(inicio > ahora)) continue;
    items.push({ clave: `ventana-${v.id}`, tipo: "ventana", href: "/portal/work-windows",
      texto: `Autorizar la ventana de trabajo «${v.title}»`, detalle: `Empieza el ${fechaHora(v.starts_at)}, hora de Lima`,
      cuando: new Date(inicio).toISOString() });
  }
  for (const o of f.ordenes ?? []) {
    if (o.status !== "completed") continue;
    items.push({ clave: `orden-${o.id}`, tipo: "orden", href: `/portal/work-orders/${o.id}`,
      texto: `Dar tu conformidad a la orden ${o.number}`, detalle: o.title, cuando: o.completed_at ?? "" });
  }
  for (const { proyecto, vista } of f.pruebas ?? []) {
    const n = vista.can_decide ? vista.cases.filter(caso => caso.status === "pendiente").length : 0;
    if (!n) continue;
    items.push({ clave: `prueba-${proyecto.id}`, tipo: "prueba", href: `/portal/projects/${proyecto.id}#pruebas-aceptacion`,
      texto: `Probar ${casos(n)} de aceptación`, detalle: proyecto.name, cuando: "" });
  }
  for (const d of f.documentos ?? []) {
    if (!d.enabled || d.expired || d.visibility !== "client" || d.status !== "active" || d.client_decision) continue;
    const cuando = d.updated_at || d.created_at || "";
    items.push({ clave: `documento-${d.id}`, tipo: "documento", href: "/portal/documents", texto: `Revisar ${d.title}`,
      detalle: [f.nombres?.get(d.project_id), cuando && fecha(cuando)].filter(Boolean).join(" · ") || undefined,
      cuando });
  }
  for (const t of f.tickets ?? []) {
    if (t.status !== "pending") continue;
    items.push({ clave: `ticket-${t.id}`, tipo: "ticket", href: "/portal/tickets",
      texto: `Responder el ticket #${t.id} · ${t.title}`, detalle: `Esperando tu respuesta, ${hace(t.updated_at)}`,
      cuando: t.updated_at ?? "" });
  }
  return items.sort((a, b) =>
    ORDEN_TIPO.indexOf(a.tipo) - ORDEN_TIPO.indexOf(b.tipo) || a.cuando.localeCompare(b.cuando));
}

type Consulta = Parameters<typeof QueryNotice>[0]["query"];

/** ¿Qué necesitan de mí hoy? Cada aviso abre su acción; una fuente caída se dice, no se cuenta como cero. */
export function PendientesCliente({ items, fallos, completo }: {
  items: Pendiente[];
  /** Fuentes visibles que aún cargan o no se pudieron leer: una sola línea de carga y un aviso por fallo. */
  fallos: { nombre: string; query: Consulta }[];
  /** Todas las fuentes visibles se leyeron bien. */
  completo: boolean;
}) {
  return (
    <section className={s.bloque} aria-labelledby="pendiente">
      <div className={s.bloqueTitulo}>
        <h3 id="pendiente">Pendiente de tu lado</h3>
      </div>
      {items.length > 0 && (
        <ul className={s.pendientes}>
          {items.map(item => {
            const Icono = ICONO[item.tipo];
            return (
              <li key={item.clave}>
                <Link className={s.pendiente} href={item.href}>
                  <Icono size={18} aria-hidden="true" className="shrink-0 text-[var(--warning)]" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {item.texto}
                    {item.detalle && <small>{item.detalle}</small>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {fallos.some(({ query }) => query.isPending && !query.isError) && (
        <p className={notice.notice} role="status">Cargando lo que espera tu respuesta…</p>
      )}
      {fallos.filter(({ query }) => query.isError).map(({ nombre, query }) => (
        <QueryNotice key={nombre} name={nombre} query={query} />
      ))}
      {items.length === 0 && completo && <p className={s.alDia}>No tienes respuestas pendientes.</p>}
    </section>
  );
}
