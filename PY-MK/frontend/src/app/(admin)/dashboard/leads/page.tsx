"use client";

import { Suspense, useMemo, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Inbox, Plus, RotateCcw } from "lucide-react";

import { useCommercialAccess } from "@/components/commercial/access";
import { AvisoModo } from "@/components/dashboard/chip-linea";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { notifyError } from "@/lib/alerts";
import { getLeads, getMisLineas, updateLeadStatus, type LeadItem } from "@/lib/api";
import { lineInMode } from "@/lib/dashboard-filters";
import { useDashboardList } from "@/lib/hooks/use-dashboard-list";
import { NOMBRE_MODO } from "@/lib/modo";
import { QK } from "@/lib/query-keys";

import { LeadDetail } from "./lead-detail";
import { canConvert, pipeline, stageOf, STAGES } from "./pipeline";
import styles from "./leads.module.css";
import { EmptyState } from "@/components/ui/empty-state";

const filters = ["open", ...STAGES.map(({ key }) => key)];
const loading = <Skeleton label="Cargando oportunidades" />;

export default function LeadsPipelinePage() {
  return <Suspense fallback={loading}><Pipeline /></Suspense>;
}

function Pipeline() {
  const { viewer, canWrite, canRead } = useCommercialAccess();
  const edit = canWrite("leads");
  const { mode, localLine, clearLine, status, setStatus } = useDashboardList(filters, "");
  const queryClient = useQueryClient();
  const [selection, setSelection] = useState<number | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [minDays, setMinDays] = useState(0);
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [target, setTarget] = useState("");
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState("");

  const lines = useQuery({
    queryKey: [...QK.misLineas(), "comercial", viewer.id], queryFn: getMisLineas, gcTime: 0, retry: false,
  });
  const leads = useQuery({
    queryKey: [...QK.leads(), "comercial", viewer.id], queryFn: getLeads, gcTime: 0, retry: false,
  });
  const scoped = useMemo(() => {
    const visible = lineInMode(lines.data, mode);
    return (leads.data ?? []).filter(lead => visible(lead.line_id));
  }, [leads.data, lines.data, mode]);
  const funnel = useMemo(() => pipeline(scoped, search, minDays, leads.dataUpdatedAt),
    [scoped, search, minDays, leads.dataUpdatedAt]);
  const selected = scoped.find(lead => lead.id === selection);
  const names = new Map(lines.data?.map(line => [line.id, line.name]));
  const dragged = scoped.find(lead => lead.id === draggedId);
  const columns = funnel.stages.filter(s => status === "open" ? s.moves.length > 0 : !status || s.key === status);
  const visible = columns.reduce((sum, s) => sum + (funnel.groups.get(s.key)?.length ?? 0), 0);
  const failed = leads.isError || (mode !== "todo" && lines.isError);
  const ready = leads.isSuccess && (mode === "todo" || lines.isSuccess);

  function reset() {
    setSearch("");
    setMinDays(0);
    setStatus("");
    setNotice("");
  }

  async function move(lead: LeadItem, to: string) {
    if (!edit || moving || !stageOf(lead)?.moves.includes(to)) return;
    setMoving(true);
    setNotice("");
    try {
      const updated = await updateLeadStatus(lead.id, to);
      await queryClient.invalidateQueries({ queryKey: QK.leads() });
      setNotice(`${lead.company_name || lead.contact_name} pasó a ${stageOf(updated)?.label ?? updated.status}.`);
    } catch (err) {
      notifyError("No se pudo cambiar la etapa", err instanceof Error ? err.message : undefined);
    } finally {
      setMoving(false);
    }
  }

  function endDrag() {
    setDraggedId(null);
    setTarget("");
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Posibles clientes</h2>
          {localLine ? (
            <Button variant="link" onClick={clearLine}>{NOMBRE_MODO[mode]} · Ver todas las líneas</Button>
          ) : ready && <AvisoModo modo={mode} visibles={scoped.length} total={leads.data?.length ?? 0} />}
        </div>
        {edit && ready && (
          <Button onClick={() => setSelection("new")}><Plus size={16} aria-hidden="true" /> Nuevo posible cliente</Button>
        )}
      </div>

      {failed ? (
        <div className="state-panel state-error" role="alert">
          <p>{leads.isError ? "No se pudieron cargar los posibles clientes." : "No se pudo comprobar la línea seleccionada."}</p>
          <Button variant="secondary" onClick={() => {
            if (leads.isError) void leads.refetch();
            if (lines.isError) void lines.refetch();
          }}>Reintentar</Button>
        </div>
      ) : !ready ? loading : !scoped.length ? (
        <EmptyState icon={Inbox} title="Todavía no hay posibles clientes en esta vista." />
      ) : (
        <>
          <div className={`panel ${styles.follow}`}>
            <div className="filter-bar">
              <label className="form-field">Buscar
                <input type="search" placeholder="Empresa, contacto, correo, teléfono, interés u origen"
                  value={search} onChange={event => { setSearch(event.target.value); setNotice(""); }} />
              </label>
              <label className="form-field">Antigüedad desde el registro
                <select value={minDays} onChange={event => { setMinDays(Number(event.target.value)); setNotice(""); }}>
                  <option value={0}>Cualquiera</option>
                  <option value={7}>7 días o más</option>
                  <option value={30}>30 días o más</option>
                </select>
              </label>
              <Button variant="outline" onClick={reset} disabled={!search && !status && !minDays}>
                <RotateCcw size={15} aria-hidden="true" /> Limpiar filtros
              </Button>
            </div>
            <div className={styles.stages} role="group" aria-label="Filtrar por etapa">
              {[{ key: "", label: "Todas", color: "var(--muted)" },
                { key: "open", label: "Abiertas", color: "var(--primary)" }, ...funnel.stages].map(item => {
                const count = !item.key ? funnel.total : item.key === "open" ? funnel.open : funnel.groups.get(item.key)?.length ?? 0;
                return (
                  <button type="button" key={item.key} aria-pressed={status === item.key}
                    onClick={() => { setStatus(status === item.key ? "" : item.key); setNotice(""); }}>
                    <span>{item.label}</span><strong>{count}</strong>
                    <span className={styles.track} aria-hidden="true">
                      <span style={{ width: `${funnel.total ? count / funnel.total * 100 : 0}%`, background: item.color }} />
                    </span>
                  </button>
                );
              })}
            </div>
            <div className={styles.summary}>
              <span>{funnel.won} ganadas de {funnel.total} {funnel.total > 0 && `(${Math.round(funnel.won * 100 / funnel.total)} %)`}</span>
              {canRead("clients") && <span>{funnel.pending} sin cliente vinculado entre las ganadas</span>}
            </div>
          </div>

          <div className={styles.results}>
            <p role="status">{notice} {visible} de {scoped.length} oportunidades. Las más antiguas primero.</p>
            {!visible ? (
              <EmptyState icon={Inbox} title="No hay coincidencias." description="Cambia la etapa o limpia los filtros." />
            ) : (
              <div className={styles.board} data-single={columns.length === 1} role="region" aria-label="Seguimiento por etapa" tabIndex={0}>
                {columns.map(column => {
                  const rows = funnel.groups.get(column.key) ?? [];
                  const canDrop = edit && dragged && stageOf(dragged)?.moves.includes(column.key);
                  return (
                    <section key={column.key} className={styles.column} data-target={target === column.key}
                      style={{ "--stage": column.color } as CSSProperties}
                      onDragOver={event => {
                        if (!canDrop) return;
                        event.preventDefault();
                        setTarget(column.key);
                      }}
                      onDragLeave={event => {
                        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setTarget("");
                      }}
                      onDrop={event => {
                        if (!canDrop || !dragged) return;
                        event.preventDefault();
                        endDrag();
                        void move(dragged, column.key);
                      }}>
                      <h3>{column.label}<span>{rows.length}</span></h3>
                      {!rows.length && <p className="muted-small">Sin oportunidades</p>}
                      <div className={styles.cards}>
                        {rows.map(({ lead, days }) => {
                          const movable = edit && column.moves.length > 0 && !moving;
                          const lineName = lead.line_id ? names.get(lead.line_id) : undefined;
                          return (
                            <article className={styles.card} key={lead.id} draggable={movable}
                              onDragStart={event => {
                                if (!movable) return;
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData("text/plain", String(lead.id));
                                setDraggedId(lead.id);
                              }} onDragEnd={endDrag}>
                              <button className={styles.contact} type="button" disabled={moving} onClick={() => setSelection(lead.id)}>
                                <span className={styles.name}>
                                  <strong>{lead.company_name || lead.contact_name}</strong>
                                  {days !== null && <span data-old={days >= 7 && column.moves.length > 0}>
                                    {days === 0 ? "Menos de 1 día" : `${days} ${days === 1 ? "día" : "días"}`}
                                  </span>}
                                </span>
                                {lead.company_name && <span>{lead.contact_name}</span>}
                                <span>{lead.email}</span>
                                {lead.phone && <span>{lead.phone}</span>}
                                {(lineName || lead.interest_area) && <span>{[lineName, lead.interest_area].filter(Boolean).join(" · ")}</span>}
                                {canRead("clients") && canConvert(lead) && <strong>Sin cliente vinculado</strong>}
                              </button>
                              {edit && column.moves.length > 0 && (
                                <div className={styles.moves}>
                                  {column.moves.map(next => {
                                    const nextStage = STAGES.find(item => item.key === next)!;
                                    const Arrow = STAGES.indexOf(nextStage) < STAGES.indexOf(column) ? ChevronLeft : ChevronRight;
                                    return (
                                      <Button variant="outline" key={next} disabled={moving}
                                        aria-label={`Mover a ${lead.company_name || lead.contact_name} a ${nextStage.label}`}
                                        onClick={() => move(lead, next)}>
                                        <Arrow size={14} aria-hidden="true" />{nextStage.label}
                                      </Button>
                                    );
                                  })}
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
      {ready && (selected || selection === "new") && (
        <LeadDetail key={selection} lead={selected} onClose={() => setSelection(null)} />
      )}
    </section>
  );
}
