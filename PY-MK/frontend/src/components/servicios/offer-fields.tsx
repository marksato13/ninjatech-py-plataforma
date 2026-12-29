"use client";

import { GitFork, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { OfferDetails, ServiceItem } from "@/lib/api";
import { PackageDiagram } from "./package-diagram";

const types = [
  ["service", "Servicio"], ["solution", "Solución"], ["product", "Producto"], ["package", "Paquete"],
] as const;

const blankComponent = { service_id: 0, quantity: 1, unit: "unidad", duration_months: null };
const blankRepo = { label: "", url: "" };
const names = new Map<string, string>(types);

export function OfferFields({ value, services, serviceId, title, disabled, canManagePrivate, onChange }: {
  title?: string;
  value: OfferDetails;
  services: ServiceItem[];
  serviceId: number;
  disabled: boolean;
  canManagePrivate: boolean;
  onChange: (value: OfferDetails) => void;
}) {
  const repositories = value.private_repositories ?? [];
  const owner = services.find((item) => item.id === serviceId);
  const candidates = services.filter((item) => item.id !== serviceId && item.active &&
    (!item.readiness || item.readiness === "available") &&
    (item.offer_type ?? "service") === "service" && (item.line_id ?? null) === (owner?.line_id ?? null));

  const linked = value.components.filter((item) => item.service_id > 0).map((item) => {
    const service = services.find((row) => row.id === item.service_id);
    return {
      title: service?.title ?? item.service_title ?? "Servicio sin nombre",
      tools: service?.tools ?? [],
      quantity: item.quantity,
      unit: item.unit,
      duration_months: item.duration_months,
      readiness: service?.readiness,
      unavailable: !candidates.some((row) => row.id === item.service_id),
    };
  });

  return (
    <section className="grid gap-3" aria-label="Tipo y composición">
      <h4>Tipo y composición</h4>
      <label className="form-field">Tipo de oferta
        <select aria-label="Tipo de oferta" value={value.kind} disabled={disabled} onChange={(event) => {
          const kind = event.target.value as OfferDetails["kind"];
          onChange({ ...value, kind, components: kind === "package" ? value.components : [] });
        }}>
          {types.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="form-field">Vigente desde
          <input type="date" value={value.valid_from ?? ""} disabled={disabled}
            onChange={(event) => onChange({ ...value, valid_from: event.target.value || null })} />
        </label>
        <label className="form-field">Vigente hasta
          <input type="date" value={value.valid_until ?? ""} min={value.valid_from ?? undefined} disabled={disabled}
            onChange={(event) => onChange({ ...value, valid_until: event.target.value || null })} />
        </label>
      </div>
      {value.kind === "package" && (
        <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0">
          <legend>Servicios del paquete</legend>
          <p className="muted-small">Vincula servicios individuales de la misma línea. La vigencia de un componente se expresa en meses.</p>
          {linked.some((part) => part.unavailable) &&
            <p className="muted-small">Antes de ofrecer el paquete, activa las fichas pendientes desde el catálogo o reemplázalas.</p>}
          <PackageDiagram title={title ?? owner?.title ?? ""} tools={value.tools ?? []} parts={linked} />
          {value.components.map((component, index) => {
            const update = (patch: Partial<typeof component>) =>
              onChange({ ...value, components: value.components.map((row, i) => i === index ? { ...row, ...patch } : row) });
            const used = new Set(value.components.filter((_, i) => i !== index).map((row) => row.service_id));
            const available = candidates.filter((item) => !used.has(item.id));
            const known = available.some((item) => item.id === component.service_id);
            return (
              <div key={index} className="panel grid min-w-0 gap-3">
                <label className="form-field">Servicio {index + 1}
                  <select aria-label={`Servicio ${index + 1}`} disabled={disabled} value={component.service_id}
                    onChange={(event) => {
                      const id = Number(event.target.value);
                      update({ service_id: id, service_title: candidates.find((row) => row.id === id)?.title ?? null });
                    }}>
                    <option value="0">Selecciona un servicio</option>
                    {component.service_id > 0 && !known && <option value={component.service_id}>{component.service_title ?? "Servicio"} (no disponible)</option>}
                    {available.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                  </select>
                </label>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="form-field">Cantidad
                    <input type="number" min={1} max={100000} value={component.quantity || ""} disabled={disabled}
                      onChange={(event) => update({ quantity: Number(event.target.value) })} />
                  </label>
                  <label className="form-field">Unidad
                    <input maxLength={32} value={component.unit} disabled={disabled}
                      onChange={(event) => update({ unit: event.target.value })} />
                  </label>
                  <label className="form-field">Meses
                    <input type="number" min={1} max={120} value={component.duration_months ?? ""} disabled={disabled}
                      onChange={(event) => update({ duration_months: event.target.value ? Number(event.target.value) : null })} />
                  </label>
                </div>
                <Button variant="ghost" disabled={disabled} onClick={() => onChange({ ...value, components: value.components.filter((_, i) => i !== index) })}>
                  <Minus size={16} aria-hidden="true" />Quitar servicio {index + 1}
                </Button>
              </div>
            );
          })}
          <Button variant="secondary" disabled={disabled || value.components.length >= 50 || !candidates.some((row) => !value.components.some((item) => item.service_id === row.id))}
            onClick={() => onChange({ ...value, components: [...value.components, blankComponent] })}>
            <Plus size={16} aria-hidden="true" />Vincular servicio
          </Button>
          {!candidates.length && <p className="muted-small">Selecciona un servicio individual activo y disponible de la misma línea o crea uno primero.</p>}
        </fieldset>
      )}
      {canManagePrivate && (
        <fieldset className="grid gap-3">
          <legend><span className="inline-flex items-center gap-2"><GitFork size={16} aria-hidden="true" />Repositorios privados</span></legend>
          <p className="muted-small">Estos enlaces solo se muestran a superadmin. GitHub conserva sus propios permisos.</p>
          {repositories.map((repo, index) => (
            <div key={index} className="panel grid gap-3">
              <label className="form-field">Nombre del repositorio {index + 1}
                <input maxLength={80} value={repo.label} disabled={disabled} onChange={(event) => onChange({
                  ...value, private_repositories: repositories.map((item, i) => i === index ? { ...repo, label: event.target.value } : item),
                })} />
              </label>
              <label className="form-field">URL de GitHub {index + 1}
                <input type="url" maxLength={230} value={repo.url} disabled={disabled} onChange={(event) => onChange({
                  ...value, private_repositories: repositories.map((item, i) => i === index ? { ...repo, url: event.target.value } : item),
                })} />
              </label>
              {repo.url.startsWith("https://github.com/") && <a href={repo.url} target="_blank" rel="noreferrer" className="underline">Abrir en GitHub</a>}
              <Button variant="ghost" disabled={disabled} onClick={() => onChange({ ...value, private_repositories: repositories.filter((_, i) => i !== index) })}>
                Quitar repositorio {index + 1}
              </Button>
            </div>
          ))}
          <Button variant="secondary" disabled={disabled || repositories.length >= 20}
            onClick={() => onChange({ ...value, private_repositories: [...repositories, blankRepo] })}>Añadir repositorio</Button>
        </fieldset>
      )}
    </section>
  );
}

export function offerLabel(kind: string) {
  return names.get(kind) ?? "Servicio";
}

export function offerFieldsValid(value: OfferDetails) {
  return (value.readiness !== "training" || !!value.training_goal?.trim())
    && (value.tools ?? []).length <= 20 && (value.tools ?? []).every((tool) => tool.trim().length > 0 && tool.trim().length <= 80)
    && (!value.valid_from || !value.valid_until || value.valid_from <= value.valid_until)
    && value.components.every((item) => item.service_id > 0 && Number.isInteger(item.quantity) && item.quantity > 0
      && item.quantity <= 100000 && item.unit.trim() && (item.duration_months === null ||
        (Number.isInteger(item.duration_months) && item.duration_months > 0 && item.duration_months <= 120)))
    && (value.private_repositories ?? []).every((repo) => repo.label.trim() && /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/?$/.test(repo.url.trim()));
}
