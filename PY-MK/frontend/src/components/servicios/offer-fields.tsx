"use client";

import { GitFork, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { OfferDetails, ServiceItem } from "@/lib/api";

const types = [
  ["service", "Servicio"], ["solution", "Solución"], ["product", "Producto"], ["package", "Paquete"],
] as const;

const blankComponent = { service_id: 0, quantity: 1, unit: "unidad", duration_months: null };
const blankRepo = { label: "", url: "" };
const names = new Map<string, string>(types);

export function OfferFields({ value, services, serviceId, disabled, canManagePrivate, onChange }: {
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
    (item.offer_type ?? "service") === "service" && (item.line_id ?? null) === (owner?.line_id ?? null));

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
        <fieldset className="grid gap-3">
          <legend>Servicios del paquete</legend>
          <p className="muted-small">Vincula servicios individuales de la misma línea. La vigencia de un componente se expresa en meses.</p>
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
          <Button variant="secondary" disabled={disabled || value.components.length >= 50 || candidates.length <= value.components.length}
            onClick={() => onChange({ ...value, components: [...value.components, blankComponent] })}>
            <Plus size={16} aria-hidden="true" />Vincular servicio
          </Button>
          {!candidates.length && <p className="muted-small">Primero crea un servicio individual activo en la misma línea.</p>}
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
  return (!value.valid_from || !value.valid_until || value.valid_from <= value.valid_until)
    && value.components.every((item) => item.service_id > 0 && Number.isInteger(item.quantity) && item.quantity > 0
      && item.quantity <= 100000 && item.unit.trim() && (item.duration_months === null ||
        (Number.isInteger(item.duration_months) && item.duration_months > 0 && item.duration_months <= 120)))
    && (value.private_repositories ?? []).every((repo) => repo.label.trim() && /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/?$/.test(repo.url.trim()));
}
