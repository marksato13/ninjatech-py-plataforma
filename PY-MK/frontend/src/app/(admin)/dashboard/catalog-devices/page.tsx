"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Columns2, Server, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ConMarca } from "@/components/ui/marca-icono";
import { CatalogDeviceFilters, CatalogDeviceItem, getCatalogDevices } from "@/lib/api";
import { QK } from "@/lib/query-keys";

import { CATEGORY_LABEL, LIFECYCLE_LABEL, MAX_MODELS, toggleModel } from "./comparison";
import { ComparisonDialog } from "./comparison-dialog";
import styles from "./comparison.module.css";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";

const CATEGORIES = ["router", "switch", "firewall", "access_point", "modem", "server", "nas", "ups"];
const LIFECYCLE_OPTIONS = ["active", "eos", "eol"];

const LIFECYCLE_COLOR: Record<string, string> = {
  active: "var(--success)",
  eos: "var(--warning)",
  eol: "var(--danger)",
};

export default function CatalogDevicesPage() {
  const [filters, setFilters] = useState<CatalogDeviceFilters>({});
  const [search, setSearch] = useState("");

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [comparing, setComparing] = useState(false);
  const activeFilters: CatalogDeviceFilters = { ...filters, q: search || undefined };

  const { data: devices = [], isLoading, isFetching, isError, refetch } = useQuery<CatalogDeviceItem[]>({
    queryKey: QK.catalogDevices(activeFilters),
    queryFn: () => getCatalogDevices(activeFilters),
  });

  // La selección sigue el orden del usuario y usa el catálogo sin filtros para conservar y actualizar cada modelo.
  const catalog = useQuery<CatalogDeviceItem[]>({ queryKey: QK.catalogDevices({}), queryFn: () => getCatalogDevices({}) });
  const allModels = catalog.data ?? [];
  const brands = Array.from(new Set(allModels.map(d => d.brand))).sort();
  const selected = selectedIds.flatMap(id => allModels.filter(model => model.id === id));
  const full = selected.length === MAX_MODELS;
  const available = catalog.isSuccess && !isError;

  function toggle(id: number) {
    setSelectedIds(ids => toggleModel(ids.filter(key => allModels.some(model => model.id === key)), id));
  }

  function updateFilter<K extends keyof CatalogDeviceFilters>(key: K, value: CatalogDeviceFilters[K]) {
    setFilters((current) => ({ ...current, [key]: value || undefined }));
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Equipos de red</h2>
        </div>
        <span className="muted-small">{devices.length} modelo{devices.length !== 1 ? "s" : ""}</span>
      </div>

      <article className="panel filters-panel">
        <div className="filters-grid">
          <input
            type="text"
            aria-label="Buscar equipo"
            placeholder="Buscar por marca, modelo o etiqueta..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select aria-label="Categoría" value={filters.category ?? ""} onChange={(e) => updateFilter("category", e.target.value)}>
            <option value="">Todas las categorías</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c] ?? c}</option>)}
          </select>
          <select aria-label="Ciclo de vida" value={filters.lifecycle_status ?? ""} onChange={(e) => updateFilter("lifecycle_status", e.target.value)}>
            <option value="">Cualquier ciclo de vida</option>
            {LIFECYCLE_OPTIONS.map((s) => <option key={s} value={s}>{LIFECYCLE_LABEL[s]}</option>)}
          </select>
        </div>
        <div className="filters-grid" style={{ marginTop: 12 }}>
          <select aria-label="Marca" value={filters.brand ?? ""} onChange={(e) => updateFilter("brand", e.target.value)}>
            <option value="">Todas las marcas</option>
            {brands.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <label className="checkbox-row">
            <input type="checkbox" checked={filters.poe === true} onChange={(e) => updateFilter("poe", e.target.checked ? true : undefined)} />
            Solo con PoE
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={filters.managed === true} onChange={(e) => updateFilter("managed", e.target.checked ? true : undefined)} />
            Solo gestionables
          </label>
        </div>
      </article>

      {catalog.isError && !isError ? (
        <div role="alert" className="state-panel state-error">
          No se pudo cargar la lista de modelos para comparar.{" "}
          <Button variant="secondary" onClick={() => catalog.refetch()}>Reintentar</Button>
        </div>
      ) : available && (
        <section className={styles.selection} aria-label="Selección para comparar">
          <div className={styles.selected}>
            <strong role="status">
              {!selected.length ? "Elige de 2 a 4 modelos para comparar."
                : full ? "4 de 4. Quita uno para elegir otro."
                : selected.length === 1 ? "1 de 4. Elige otro modelo." : `${selected.length} de 4 modelos`}
            </strong>
            {selected.map(model => (
              <Button key={model.id} variant="secondary" onClick={() => toggle(model.id)}
                aria-label={`Quitar ${model.brand} ${model.model} de la comparación`}>
                {model.brand} {model.model} <X size={14} aria-hidden="true" />
              </Button>
            ))}
          </div>
          <div className="panel-actions">
            {selected.length > 0 && <Button variant="ghost" onClick={() => setSelectedIds([])}>Vaciar</Button>}
            <Button disabled={selected.length < 2} aria-haspopup="dialog" onClick={() => setComparing(true)}>
              <Columns2 size={16} aria-hidden="true" /> Comparar
            </Button>
          </div>
        </section>
      )}
      {comparing && available && selected.length >= 2 && (
        <ComparisonDialog models={selected} onClose={() => setComparing(false)} />
      )}

      {isLoading ? (
        <LoadingState>Cargando catálogo…</LoadingState>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} retrying={isFetching}>No se pudo cargar el catálogo.</ErrorState>
      ) : devices.length === 0 ? (
        <EmptyState icon={Server} title="Sin modelos que coincidan con los filtros." />
      ) : (
        <div className="card-grid">
          {devices.map((device) => (
            <article key={device.id} className="card" style={{ borderLeft: `3px solid ${LIFECYCLE_COLOR[device.lifecycle_status] ?? "var(--line)"}` }}>
              <Link href={`/dashboard/catalog-devices/${device.id}`} className={styles.cardLink}>
                <div className="card-header">
                  <div className="card-title">
                    <strong><ConMarca nombre={`${device.brand} ${device.model}`} marca={device.brand} size={14} /></strong>
                    <span className="card-subtitle">{CATEGORY_LABEL[device.category] ?? device.category}</span>
                  </div>
                  <div className="card-badges">
                    <span className="badge" style={{ color: LIFECYCLE_COLOR[device.lifecycle_status], background: `color-mix(in srgb, ${LIFECYCLE_COLOR[device.lifecycle_status] ?? "var(--muted)"} 12%, transparent)` }}>
                      {LIFECYCLE_LABEL[device.lifecycle_status] ?? device.lifecycle_status}
                    </span>
                  </div>
                </div>
                <div className="card-meta">
                  {device.port_count ? <div><span className="card-label">Puertos</span><span>{device.port_count} · {device.port_speed}</span></div> : null}
                  {device.poe ? <div><span className="card-label">PoE</span><span>{device.poe_budget_w ? `${device.poe_budget_w}W` : "Sí"}</span></div> : null}
                  {device.price_range_usd ? <div><span className="card-label">Precio ref.</span><span>USD {device.price_range_usd}</span></div> : null}
                </div>
              </Link>
              <label className={styles.pick}>
                <input type="checkbox"
                  aria-label={`Comparar ${device.brand} ${device.model}`}
                  checked={selectedIds.includes(device.id)}
                  disabled={!available || (full && !selectedIds.includes(device.id))}
                  onChange={() => toggle(device.id)} />
                Comparar
              </label>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
