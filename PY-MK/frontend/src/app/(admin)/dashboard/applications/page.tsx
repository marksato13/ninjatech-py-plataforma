"use client";

import Link from "next/link";
import { UserSearch } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import {
  type DashboardUser,
  getJobApplications,
  getMisLineas,
  getUsers,
  JobApplicationFilters,
} from "@/lib/api";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { notifyError } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { EmptyState } from "@/components/ui/empty-state";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { LoadingState } from "@/components/ui/query-state";

type FilterState = {
  status: string;
  desiredRole: string;
  reviewerId: string;
  dateFrom: string;
  dateTo: string;
};

const defaultFilters: FilterState = {
  status: "",
  desiredRole: "",
  reviewerId: "",
  dateFrom: "",
  dateTo: "",
};

const statusOptions = [
  { value: "", label: "Todos los estados" },
  { value: "new", label: "Nuevo" },
  { value: "screening", label: "Revisión inicial" },
  { value: "interview", label: "Entrevista" },
  { value: "offer", label: "Oferta" },
  { value: "hired", label: "Contratado" },
  { value: "rejected", label: "Rechazado" },
  { value: "withdrawn", label: "Retirado" },
  { value: "on_hold", label: "En espera" },
];

const statusLabelMap = new Map(statusOptions.map((option) => [option.value, option.label]));

function formatStatus(value?: string | null) {
  if (!value) return "Sin estado";
  return statusLabelMap.get(value) || value.replaceAll("_", " ");
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return value;
  return parsed.toLocaleDateString("es-PE", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

const scoreFormatter = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const reviewCountFormatter = new Intl.NumberFormat("es-ES");

const SIN_USUARIOS: DashboardUser[] = [];

export default function DashboardApplicationsPage() {
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [appliedFilters, setAppliedFilters] = useState<FilterState>(defaultFilters);

  const sessionUser = useMemo(() => getStoredUser(), []);
  const hayFiltros = Object.values(appliedFilters).some(Boolean);
  const isAdmin = sessionUser ? isAdminRole(sessionUser.role) : false;
  const { data: users = SIN_USUARIOS, error: errorUsuarios } = useQuery({ queryKey: QK.users(), queryFn: getUsers, enabled: isAdmin });
  const reviewerOptions = useMemo(
    () => users.filter((user) => user.role_code !== "client"),
    [users],
  );

  const { data: lineas = [] } = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, enabled: isAdmin });
  const nombreLinea = (id?: number | null) => (id ? lineas.find((l) => l.id === id)?.name ?? "Línea apagada" : "Sin línea");

  const query: JobApplicationFilters = {};
  if (appliedFilters.status) query.status = appliedFilters.status;
  if (appliedFilters.desiredRole) query.desired_role = appliedFilters.desiredRole.trim();
  if (appliedFilters.reviewerId) query.reviewer_id = Number(appliedFilters.reviewerId);
  if (appliedFilters.dateFrom) query.date_from = appliedFilters.dateFrom;
  if (appliedFilters.dateTo) query.date_to = appliedFilters.dateTo;
  const { data: items = [], isLoading: loading, error: errorLista } = useQuery({
    queryKey: QK.jobApplications(query),
    queryFn: () => getJobApplications(query),
    retry: false,
  });

  const falloLista = errorLista ? (errorLista instanceof Error ? errorLista.message : "No se pudieron cargar postulaciones") : "";
  const error = falloLista
    || (errorUsuarios ? (errorUsuarios instanceof Error ? errorUsuarios.message : "No se pudo cargar revisores") : "");

  useEffect(() => {
    if (falloLista) notifyError("No se pudieron cargar", falloLista);
  }, [falloLista]);

  function handleApplyFilters() {
    setAppliedFilters(filters);
  }

  function handleClearFilters() {
    setFilters(defaultFilters);
    setAppliedFilters(defaultFilters);
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Postulaciones</h2>
        </div>
      </div>

      <article className="panel filters-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Filtros</p>
            <h3>{isAdmin ? "Filtra por estado, rol o revisor" : "Filtra por estado o rol"}</h3>
          </div>
          <div className="panel-actions">
            <button className="button button-secondary" type="button" onClick={handleApplyFilters}>
              Aplicar
            </button>
            <button className="button button-ghost" type="button" onClick={handleClearFilters}>
              Limpiar
            </button>
          </div>
        </div>
        <div className="filters-grid">
          <input
            aria-label="Rol deseado"
            placeholder="Rol deseado"
            value={filters.desiredRole}
            onChange={(event) => setFilters((current) => ({ ...current, desiredRole: event.target.value }))}
          />
          <select
            aria-label="Estado"
            value={filters.status}
            onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}
          >
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {isAdmin ? (
            <select
              aria-label="Revisor"
              value={filters.reviewerId}
              onChange={(event) => setFilters((current) => ({ ...current, reviewerId: event.target.value }))}
            >
              <option value="">Todos los revisores</option>
              {reviewerOptions.map((reviewer) => (
                <option key={reviewer.id} value={reviewer.id}>
                  {reviewer.full_name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <div className="filters-dates">
          <label>
            Desde
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))}
            />
          </label>
          <label>
            Hasta
            <input
              type="date"
              value={filters.dateTo}
              onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))}
            />
          </label>
        </div>
      </article>

      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <article className="panel">
        {loading ? <LoadingState>Cargando postulaciones…</LoadingState> : null}
        {!loading && !error && items.length === 0 ? (
          <EmptyState
            icon={UserSearch}
            title={hayFiltros ? "Ninguna postulación con estos filtros" : "Aún no hay postulaciones"}
            description={hayFiltros ? "Prueba con otro estado, rol o rango de fechas." : "Cuando alguien se postule, aparecerá aquí."}
            action={hayFiltros ? { label: "Limpiar filtros", onClick: handleClearFilters } : undefined}
          />
        ) : null}
        {!loading && items.length > 0 ? (
          <div className="card-grid">
            {items.map((item) => (
              <article className="card" key={item.id}>
                <div className="card-header">
                  <div className="card-title">
                    <strong>{item.full_name}</strong>
                    <span className="card-subtitle [overflow-wrap:anywhere]">{item.email}</span>
                  </div>
                  <div className="card-badges">
                    <span className={`badge ${getStatusBadgeClass(item.status)}`}>
                      {formatStatus(item.status)}
                    </span>
                  </div>
                </div>
                <div className="card-meta">
                  <div>
                    <span className="card-label">Rol deseado</span>
                    <span>{item.desired_role || "Sin rol"}</span>
                  </div>
                  <div>
                    <span className="card-label">Teléfono</span>
                    <span>{item.phone || "-"}</span>
                  </div>
                  <div>
                    <span className="card-label">Origen</span>
                    <span>{item.source || "-"}</span>
                  </div>
                  <div>
                    <span className="card-label">Línea</span>
                    <span>{isAdmin ? nombreLinea(item.line_id) : "-"}</span>
                  </div>
                  <div>
                    <span className="card-label">Fecha</span>
                    <span>{formatDate(item.created_at)}</span>
                  </div>
                  <div>
                    <span className="card-label">Puntaje</span>
                    <span className="tabular-nums">
                      {item.average_score == null
                        ? "Sin evaluar"
                        : `${scoreFormatter.format(item.average_score)} · ${reviewCountFormatter.format(item.review_count)} ${item.review_count === 1 ? "evaluación" : "evaluaciones"}`}
                    </span>
                  </div>
                </div>
                <div className="card-actions">
                  <Link className="button button-secondary" href={`/dashboard/applications/${item.id}`}>
                    Ver detalle
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </article>
    </section>
  );
}
