"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AuditItem, DashboardUser, exportAuditLogs, getAuditLogs, getUsers } from "@/lib/api";
import { GraficoBarras } from "@/components/ui/grafico-barras";
import { QK } from "@/lib/query-keys";
import { notifyError } from "@/lib/alerts";
import { getAuditActionLabel, getAuditEntityLabel } from "@/lib/audit-labels";
import { History } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { horaAuditoria, instanteUtc } from "@/components/auditoria/hora";

const ACTION_BADGE: Record<string, string> = {
  "client.created":       "badge-active",
  "client.updated":       "badge-pending",
  "client.deleted":       "badge-rejected",
  "client.access_granted": "badge-active",
  "client.access_revoked": "badge-rejected",
  "user.created":         "badge-active",
  "user.updated":         "badge-pending",
  "user.deleted":         "badge-rejected",
  "integration.created":  "badge-active",
  "integration.updated":  "badge-pending",
  "device.created":       "badge-active",
  "device.updated":       "badge-pending",
  "device.retired":       "badge-archived",
  "review.created":       "badge-active",
  "review.updated":       "badge-pending",
  "review.closed":        "badge-approved",
  "ticket.created":       "badge-active",
  "ticket.updated":       "badge-pending",
  "ticket.resolved":      "badge-approved",
};

function actionColor(action: string): string {
  if (action.includes("delete") || action.includes("retired")) return "var(--danger)";
  if (action.includes("create")) return "var(--success)";
  if (action.includes("update") || action.includes("closed") || action.includes("resolved")) return "var(--warning)";
  return "var(--primary)";
}

export default function DashboardAuditPage() {
  return (
    <Suspense fallback={<div className="state-panel">Cargando auditoría…</div>}>
      <AuditPageInner />
    </Suspense>
  );
}

const PAGE_SIZE = 50;
/** Conserva la fuente de opciones del listado anterior, independiente de la página. */
const OPTIONS_LIMIT = 1000;
const FILTER_KEYS = ["action", "entity_type", "entity_id", "date_from", "date_to", "user_id"] as const;
const FILTER_FIELD = "grid min-w-0 content-start gap-1 text-sm [&>input]:min-w-0 [&>input]:text-base [&>select]:min-w-0 [&>select]:text-base";

function updateFilterParams(changes: Partial<Record<(typeof FILTER_KEYS)[number], string>>) {
  const url = new URL(window.location.href);
  for (const key of FILTER_KEYS) {
    const value = changes[key];
    if (value === undefined) continue;
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  url.searchParams.delete("page");
  window.history.replaceState(null, "", url);
}

function updatePage(page: number) {
  const url = new URL(window.location.href);
  if (page > 1) url.searchParams.set("page", String(page));
  else url.searchParams.delete("page");
  window.history.replaceState(null, "", url);
}

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function AuditPageInner() {
  const searchParams = useSearchParams();
  const requestedPage = Number(searchParams.get("page") ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    && Number.isSafeInteger(requestedPage * PAGE_SIZE) ? requestedPage : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const filterAction = searchParams.get("action") ?? "";
  const filterEntity = searchParams.get("entity_type") ?? "";
  const filterEntityId = searchParams.get("entity_id") ?? "";
  const dateFrom = searchParams.get("date_from") ?? "";
  const dateTo = searchParams.get("date_to") ?? "";
  const author = searchParams.get("user_id") ?? "";
  const authorId = Number(author);
  const validAuthor = /^[1-9]\d*$/.test(author) && Number.isSafeInteger(authorId);
  const fromError = dateFrom && !isCalendarDate(dateFrom) ? "Elige una fecha de inicio válida." : "";
  const toError = dateTo && !isCalendarDate(dateTo) ? "Elige una fecha de fin válida."
    : !fromError && dateFrom && dateTo && dateFrom > dateTo ? "Elige una fecha igual o posterior a Desde." : "";
  const filtersInvalid = Boolean(fromError || toError || (author && !validAuthor));
  const hasFilters = FILTER_KEYS.some((key) => searchParams.get(key));
  const dateAuthorFilters = {
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    user_id: validAuthor ? authorId : undefined,
  };
  const [exporting, setExporting] = useState<"pdf" | "xlsx" | null>(null);

  const filters = {
    action: filterAction || undefined,
    entity_type: filterEntity || undefined,
    entity_id: filterEntityId || undefined,
    ...dateAuthorFilters,
  };
  const { data: items = [], error: itemsError, isLoading, isFetching, refetch } = useQuery<AuditItem[]>({
    queryKey: [...QK.auditLogs(PAGE_SIZE + 1), { ...filters, offset }],
    queryFn: () => getAuditLogs(PAGE_SIZE + 1, { ...filters, offset }),
    placeholderData: () => undefined,
    enabled: !filtersInvalid,
  });
  const { data: optionItems = [] } = useQuery<AuditItem[]>({
    queryKey: [...QK.auditLogs(OPTIONS_LIMIT), dateAuthorFilters],
    queryFn: () => getAuditLogs(OPTIONS_LIMIT, dateAuthorFilters),
    placeholderData: () => undefined,
    enabled: !filtersInvalid,
  });

  const { data: users = [] } = useQuery<DashboardUser[]>({
    queryKey: QK.users(),
    queryFn: () => getUsers(),
  });

  const error = itemsError;

  function userName(userId?: number | null) {
    if (!userId) return "Sistema";
    return users.find((u) => u.id === userId)?.full_name || `Usuario #${userId}`;
  }

  const actionTypes = [...new Set([filterAction, ...optionItems.map((i) => i.action)].filter(Boolean))].sort();
  const entityTypes = [...new Set([filterEntity, ...optionItems.map((i) => i.entity_type)].filter(Boolean))].sort();

  const filtered = useMemo(() => items.slice(0, PAGE_SIZE), [items]);
  const hasNextPage = items.length > PAGE_SIZE;

  const frecuentes = useMemo(() => {
    const conteo = new Map<string, number>();
    for (const i of filtered) conteo.set(i.action, (conteo.get(i.action) ?? 0) + 1);
    return [...conteo].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([accion, valor]) => ({ nombre: getAuditActionLabel(accion), valor }));
  }, [filtered]);

  async function handleExport(format: "pdf" | "xlsx") {
    if (filtersInvalid || exporting) return;
    setExporting(format);
    try {
      await exportAuditLogs(format, filters);
    } catch (err) {
      notifyError("No se pudo exportar", err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(null);
    }
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div><h2>Auditoría</h2></div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          {!filtersInvalid && !isLoading && !error && <span style={{ color: "var(--muted)", fontSize: "0.9rem" }}>{filtered.length} evento{filtered.length !== 1 ? "s" : ""} en la página actual</span>}
          <button className="button button-ghost" type="button" disabled={filtersInvalid || exporting !== null} onClick={() => handleExport("pdf")}>{exporting === "pdf" ? "Generando…" : "Exportar PDF"}</button>
          <button className="button button-ghost" type="button" disabled={filtersInvalid || exporting !== null} onClick={() => handleExport("xlsx")}>{exporting === "xlsx" ? "Generando…" : "Exportar XLSX"}</button>
        </div>
      </div>


      <search className="panel filters-panel" aria-label="Filtros de auditoría">
        <div className="filters-grid !grid-cols-1 sm:!grid-cols-3 [&_input:focus-visible]:outline [&_select:focus-visible]:outline">
          <div className={FILTER_FIELD}>
            <label htmlFor="audit-action">Acción</label>
            <select id="audit-action" name="action" value={filterAction} onChange={(e) => updateFilterParams({ action: e.target.value })}>
              <option value="">Todas las acciones</option>
              {actionTypes.map((a) => <option key={a} value={a}>{getAuditActionLabel(a)}</option>)}
            </select>
          </div>
          <div className={FILTER_FIELD}>
            <label htmlFor="audit-entity">Entidad</label>
            <select id="audit-entity" name="entity_type" value={filterEntity} onChange={(e) => updateFilterParams({ entity_type: e.target.value })}>
              <option value="">Todas las entidades</option>
              {entityTypes.map((e) => <option key={e} value={e}>{getAuditEntityLabel(e)}</option>)}
            </select>
          </div>
          <div className={FILTER_FIELD}>
            <label htmlFor="audit-entity-id">ID de la entidad</label>
            <input id="audit-entity-id" name="entity_id" autoComplete="off" inputMode="numeric"
              value={filterEntityId} onChange={(e) => updateFilterParams({ entity_id: e.target.value.replace(/\D/g, "") })} />
          </div>
          <div className={FILTER_FIELD}>
            <label htmlFor="audit-from">Desde</label>
            <input id="audit-from" name="date_from" type="date" autoComplete="off"
              value={fromError ? "" : dateFrom} onChange={(e) => updateFilterParams({ date_from: e.target.value })}
              aria-invalid={Boolean(fromError)} aria-describedby={fromError ? "audit-from-error" : undefined} />
            <div id="audit-from-error" aria-live="polite">{fromError && <p className="form-error m-0">{fromError}</p>}</div>
          </div>
          <div className={FILTER_FIELD}>
            <label htmlFor="audit-to">Hasta</label>
            <input id="audit-to" name="date_to" type="date" autoComplete="off"
              value={dateTo && isCalendarDate(dateTo) ? dateTo : ""} onChange={(e) => updateFilterParams({ date_to: e.target.value })}
              aria-invalid={Boolean(toError)} aria-describedby={toError ? "audit-to-error" : undefined} />
            <div id="audit-to-error" aria-live="polite">{toError && <p className="form-error m-0">{toError}</p>}</div>
          </div>
          <div className={FILTER_FIELD}>
            <label htmlFor="audit-author">Autor</label>
            <select id="audit-author" name="user_id" value={author} onChange={(e) => updateFilterParams({ user_id: e.target.value })}>
              <option value="">Todos</option>
              {author && !users.some((user) => String(user.id) === author) && (
                <option value={author}>{validAuthor ? userName(authorId) : "Autor no válido"}</option>
              )}
              {users.map((user) => <option key={user.id} value={user.id}>{user.full_name || `Usuario #${user.id}`}</option>)}
            </select>
          </div>
        </div>
        <button className="button button-ghost aria-disabled:opacity-50" type="button" aria-disabled={!hasFilters}
          onClick={() => { if (hasFilters) updateFilterParams(Object.fromEntries(FILTER_KEYS.map((key) => [key, ""]))); }}>
          Limpiar filtros
        </button>
        {filterEntityId && (
          <p style={{ margin: "8px 0 0", fontSize: "0.78rem", color: "var(--muted)" }}>
            Filtrando por {filterEntity || "entidad"} #{filterEntityId}
          </p>
        )}
        <p style={{ margin: "8px 0 0", fontSize: "0.78rem", color: "var(--muted)" }}>
          Las exportaciones aplican estos filtros y están limitadas a 5,000 eventos más recientes.
        </p>
        <p style={{ margin: "8px 0 0", fontSize: "0.78rem", color: "var(--muted)" }}>
          Las horas de la lista están en hora de Lima. Desde y Hasta cuentan el día en UTC: en Lima, de las 19:00 del día anterior a las 18:59 del día elegido.
        </p>
      </search>

      {!filtersInvalid && filtered.length > 0 && (
        <GraficoBarras forma="filas" titulo="Acciones más frecuentes" descripcion="De la página actual, con los filtros de arriba" unidad="Eventos" datos={frecuentes} />
      )}

      <article className="panel" aria-busy={isFetching}>
        {filtersInvalid ? (
          <div className="empty-state">Corrige los filtros para ver o exportar los eventos.</div>
        ) : isLoading ? (
          <LoadingState>Cargando eventos…</LoadingState>
        ) : error ? (
          <ErrorState onRetry={() => void refetch()} retrying={isFetching}>No se pudo cargar el registro de auditoría{error instanceof Error ? `: ${error.message}` : "."}</ErrorState>
        ) : filtered.length === 0 ? (
          <EmptyState icon={History} title={page > 1 ? "No hay eventos en esta página. Vuelve a la página anterior." : hasFilters ? "Sin eventos para los filtros seleccionados." : "No hay eventos registrados."} />
        ) : (
          <div className="table-like">
            <div className="table-row table-head !grid-cols-[150px_200px_minmax(0,1fr)_70px_160px] max-[900px]:!hidden">
              <span>Fecha y hora (Lima)</span>
              <span>Acción</span>
              <span>Entidad</span>
              <span>ID</span>
              <span>Usuario</span>
            </div>
            {filtered.map((item) => (
              <div className="table-row items-center !grid-cols-[150px_200px_minmax(0,1fr)_70px_160px] max-[900px]:!grid-cols-1" key={item.id}>
                <span style={{ color: "var(--muted)", fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                  <time dateTime={instanteUtc(item.created_at)?.toISOString()}>{horaAuditoria(item.created_at)}</time>
                </span>
                <span>
                  <span
                    className={`badge ${ACTION_BADGE[item.action] ?? "badge-draft"}`}
                    style={{ fontSize: "0.68rem", borderLeft: `3px solid ${actionColor(item.action)}` }}
                  >
                    {getAuditActionLabel(item.action)}
                  </span>
                </span>
                <span className="muted-small" title={item.entity_type || undefined}>{getAuditEntityLabel(item.entity_type)}</span>
                <span className="muted-small">{item.entity_id || "—"}</span>
                <span style={{ fontSize: "0.82rem" }}>{userName(item.user_id)}</span>
              </div>
            ))}
          </div>
        )}
      </article>
      <nav aria-label="Páginas de auditoría" className="flex flex-wrap items-center gap-3">
        <button type="button" className="button button-ghost focus-visible:outline focus-visible:outline-offset-2"
          disabled={filtersInvalid || isFetching || page === 1} onClick={() => updatePage(page - 1)}>
          Anterior
        </button>
        <span className="muted-small tabular-nums" aria-live="polite" aria-atomic="true">
          Página {page}{!filtersInvalid && !isLoading && !error ? ` · ${filtered.length} eventos en la página actual` : ""}
        </span>
        <button type="button" className="button button-ghost focus-visible:outline focus-visible:outline-offset-2"
          disabled={filtersInvalid || isFetching || Boolean(error) || !hasNextPage} onClick={() => updatePage(page + 1)}>
          Siguiente
        </button>
      </nav>
    </section>
  );
}
