"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { getMisLineas, getProjects, getSecurityReviews, getWorkOrders, getWorkWindows } from "@/lib/api";
import { QK } from "@/lib/query-keys";
import { useWorkAccess } from "@/components/dashboard/inicio/use-work-access";
import { diaDeLima } from "@/components/ordenes/etiquetas";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { diaLima, filtrar, horaLima, lista, porDia, semanaDe, semanasDelMes, sumarDias, type Evento, type Filtros } from "./datos";
import s from "./calendario.module.css";

type Vista = "mes" | "semana" | "lista";
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const TIPO = { ventana: "Ventana", orden: "Orden", revision: "Revisión", proyecto: "Proyecto" } as const;
const POR_CELDA = 3;

const fechaLarga = (dia: string) => new Date(`${dia}T12:00:00Z`).toLocaleDateString("es-PE",
  { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const mesYAnio = (dia: string) => new Date(`${dia}T12:00:00Z`).toLocaleDateString("es-PE",
  { month: "long", year: "numeric", timeZone: "UTC" });

/** En el celular manda la lista. */
const vistaInicial = (): Vista =>
  typeof window !== "undefined" && window.matchMedia?.("(max-width: 700px)").matches ? "lista" : "mes";

/** D-42 · el calendario de trabajo. Cada fuente es la misma que ya ve la persona en su pantalla. */
export function CalendarioTrabajo() {
  const { access, error } = useWorkAccess();
  if (error) return <ErrorState>No se pudo comprobar tu acceso para armar el calendario.</ErrorState>;
  if (!access) return <LoadingState>Preparando el calendario…</LoadingState>;
  return (
    <Calendario
      viewer={access.viewer.id}
      ordenes={access.canRead("work-orders") ? "equipo" : access.assignedOnly ? "propias" : null}
      revisiones={access.canRead("reviews")}
      proyectos={access.canRead("projects")}
    />
  );
}

type Props = { viewer: number; ordenes: "equipo" | "propias" | null; revisiones: boolean; proyectos: boolean };

export function Calendario({ viewer, ordenes, revisiones, proyectos }: Props) {
  const hoy = diaDeLima();
  const [vista, setVista] = useState<Vista>(vistaInicial);
  const [cursor, setCursor] = useState(hoy);
  const [filtros, setFiltros] = useState<Filtros>({ persona: null, linea: null });

  const qVentanas = useQuery({ queryKey: QK.workWindows(), queryFn: () => getWorkWindows() });
  const qOrdenes = useQuery({ queryKey: QK.workOrders(), queryFn: getWorkOrders, enabled: ordenes !== null });
  const qRevisiones = useQuery({ queryKey: QK.reviews(), queryFn: () => getSecurityReviews(), enabled: revisiones });
  const qProyectos = useQuery({ queryKey: QK.projects(), queryFn: () => getProjects(), enabled: proyectos });
  const qLineas = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, staleTime: 60_000 });

  const eventos = armar();
  function armar(): Evento[] {
    const lineaDe = new Map((qProyectos.data ?? []).map((p) => [p.id, p.line_id ?? null]));
    const salida: Evento[] = [];
    for (const v of qVentanas.data ?? []) {
      if (["rejected", "cancelled"].includes(v.status)) continue;
      salida.push({ key: `v-${v.id}`, tipo: "ventana", titulo: v.title, inicio: v.starts_at, fin: v.ends_at,
        href: `/dashboard/projects/${v.project_id}`, personas: v.requested_by_user_id ? [v.requested_by_user_id] : [],
        lineId: lineaDe.get(v.project_id) ?? null });
    }
    for (const o of ordenes ? qOrdenes.data ?? [] : []) {
      if (!o.scheduled_for || o.status === "cancelled") continue;
      salida.push({ key: `o-${o.id}`, tipo: "orden", titulo: `${o.number}: ${o.title}`, inicio: o.scheduled_for,
        href: ordenes === "equipo" ? `/dashboard/work-orders/${o.id}` : `/dashboard/mis-ordenes#orden-${o.id}`,
        personas: o.assigned_to ? [o.assigned_to] : [], lineId: o.line_id ?? null });
    }
    for (const r of revisiones ? qRevisiones.data ?? [] : []) {
      if (!r.scheduled_at) continue;
      salida.push({ key: `r-${r.id}`, tipo: "revision", titulo: `Revisión #${r.id}`, inicio: r.scheduled_at,
        href: `/dashboard/security-reviews/${r.id}`, personas: r.reviewer_user_id ? [r.reviewer_user_id] : [] });
    }
    for (const p of proyectos ? qProyectos.data ?? [] : []) {
      const comun = { tipo: "proyecto" as const, href: `/dashboard/projects/${p.id}`, personas: [], lineId: p.line_id ?? null };
      if (p.start_date) salida.push({ ...comun, key: `pi-${p.id}`, titulo: `Inicio: ${p.name}`, inicio: p.start_date.slice(0, 10) });
      if (p.end_date) salida.push({ ...comun, key: `pf-${p.id}`, titulo: `Cierre previsto: ${p.name}`, inicio: p.end_date.slice(0, 10) });
    }
    return salida;
  }

  const visibles = filtrar(eventos, filtros);
  const nombres = new Map<number, string>();
  for (const o of ordenes === "equipo" ? qOrdenes.data ?? [] : []) {
    if (o.assigned_to && o.assignee_name && o.assigned_to !== viewer) nombres.set(o.assigned_to, o.assignee_name);
  }
  const personas = [...nombres].sort((a, b) => a[1].localeCompare(b[1], "es"));

  const fallos = [
    { q: qVentanas, que: "las ventanas de trabajo" },
    { q: qOrdenes, que: "las órdenes" },
    { q: qRevisiones, que: "las revisiones" },
    { q: qProyectos, que: "los proyectos" },
  ].filter((f) => f.q.isError);
  const cargando = [qVentanas, ...(ordenes ? [qOrdenes] : []), ...(revisiones ? [qRevisiones] : []),
    ...(proyectos ? [qProyectos] : [])].some((q) => q.isPending);

  const paso = vista === "mes" ? 0 : vista === "semana" ? 7 : 31;
  function avanzar(sentido: 1 | -1) {
    if (vista === "mes") {
      const [a, m] = cursor.split("-").map(Number);
      const d = new Date(Date.UTC(a, m - 1 + sentido, 1));
      setCursor(d.toISOString().slice(0, 10));
    } else setCursor(sumarDias(cursor, sentido * paso));
  }

  const titulo = vista === "mes" ? mesYAnio(cursor)
    : vista === "semana" ? `Semana del ${fechaLarga(semanaDe(cursor)[0])}` : `Desde el ${fechaLarga(cursor)}`;

  return (
    <article className={`panel ${s.calendario}`} aria-labelledby="calendario-titulo">
      <div className={s.barra}>
        <h3 id="calendario-titulo" className={s.titulo}>{titulo}</h3>
        <div className={s.grupo} role="group" aria-label="Moverse por el calendario">
          <button className="button button-ghost button-sm" type="button" onClick={() => avanzar(-1)}>Anterior</button>
          <button className="button button-ghost button-sm" type="button" onClick={() => setCursor(hoy)}>Hoy</button>
          <button className="button button-ghost button-sm" type="button" onClick={() => avanzar(1)}>Siguiente</button>
        </div>
        <div className={s.grupo} role="group" aria-label="Vista">
          {(["mes", "semana", "lista"] as const).map((v) => (
            <button key={v} className={`button button-sm ${vista === v ? "button-secondary" : "button-ghost"}`} type="button"
              aria-pressed={vista === v} onClick={() => setVista(v)}>
              {v === "mes" ? "Mes" : v === "semana" ? "Semana" : "Lista"}
            </button>
          ))}
        </div>
      </div>
      <div className={s.filtros}>
        <label>Persona
          <select aria-label="Persona" value={filtros.persona ?? ""}
            onChange={(e) => setFiltros({ ...filtros, persona: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Todas</option>
            <option value={viewer}>Solo lo mío</option>
            {personas.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </label>
        {(qLineas.data?.length ?? 0) > 1 && (
          <label>Línea
            <select aria-label="Línea" value={filtros.linea ?? ""}
              onChange={(e) => setFiltros({ ...filtros, linea: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Todas</option>
              {qLineas.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {fallos.map(({ q, que }) => (
        <ErrorState key={que} onRetry={() => void q.refetch()} retrying={q.isFetching}>
          No se pudieron cargar {que}. El calendario muestra el resto.
        </ErrorState>
      ))}
      {cargando ? <LoadingState>Cargando el calendario…</LoadingState>
        : vista === "lista" ? <VistaLista eventos={visibles} desde={cursor} />
          : <Rejilla eventos={visibles} semanas={vista === "mes" ? semanasDelMes(cursor) : [semanaDe(cursor)]}
            mes={vista === "mes" ? cursor.slice(0, 7) : null} hoy={hoy}
            verDia={(d) => { setCursor(d); setVista("lista"); }} />}
    </article>
  );
}

function Entrada({ e, dia }: { e: Evento; dia?: string }) {
  const hora = horaLima(e.inicio);
  // Lo que empezó el día anterior (un trabajo que cruza medianoche) se marca como «sigue».
  const sigue = Boolean(dia && hora && diaLima(e.inicio) !== dia);
  return (
    <Link href={e.href} prefetch={false} className={`${s.evento} ${s[e.tipo]}`}>
      <span className={s.hora}>{sigue ? "sigue" : hora ?? "todo el día"}</span>
      <span className={s.nombre}><span className="sr-only">{TIPO[e.tipo]}: </span>{e.titulo}</span>
    </Link>
  );
}

function Rejilla({ eventos, semanas, mes, hoy, verDia }: {
  eventos: Evento[]; semanas: string[][]; mes: string | null; hoy: string; verDia: (dia: string) => void;
}) {
  const dias = porDia(eventos, semanas.flat());
  return (
    <div className={s.rejilla} role="grid" aria-label="Calendario">
      <div role="row" className={s.cabecera}>
        {DIAS.map((d) => <span role="columnheader" key={d}>{d}</span>)}
      </div>
      {semanas.map((semana) => (
        <div role="row" key={semana[0]} className={s.semana}>
          {semana.map((dia) => {
            const del = dias.get(dia) ?? [];
            const fuera = mes !== null && !dia.startsWith(mes);
            const limite = mes ? POR_CELDA : del.length;
            return (
              <div role="gridcell" key={dia} aria-label={fechaLarga(dia)}
                className={`${s.celda} ${fuera ? s.fuera : ""} ${dia === hoy ? s.hoy : ""}`}>
                <span className={s.numero}>{Number(dia.slice(8))}</span>
                {del.slice(0, limite).map((e) => <Entrada key={e.key} e={e} dia={dia} />)}
                {del.length > limite && (
                  <button className={`button button-ghost button-sm ${s.mas}`} type="button" onClick={() => verDia(dia)}>
                    {del.length - limite} más
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function VistaLista({ eventos, desde }: { eventos: Evento[]; desde: string }) {
  const dias = lista(eventos, desde);
  if (!dias.length) return <p className="muted-small">No hay nada programado en los próximos 31 días.</p>;
  return (
    <ol className={s.lista}>
      {dias.map(({ dia, eventos: del }) => (
        <li key={dia}>
          <h4 className={s.dia}>{fechaLarga(dia)}</h4>
          {del.map((e) => <Entrada key={e.key} e={e} dia={dia} />)}
        </li>
      ))}
    </ol>
  );
}
