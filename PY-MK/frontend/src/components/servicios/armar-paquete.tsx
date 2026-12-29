import type { ServiceItem } from "@/lib/api";
import { slugDe } from "./datos";
import { OFERTAS, type PackagePart } from "./ofertas";

export function prepararPartes(parts: PackagePart[], services: ServiceItem[], choices: Record<number, number>, area: string) {
  const candidates = services.filter((s) => (s.offer_type ?? "service") === "service" &&
    (area ? s.area_id === Number(area) : s.line_id == null));
  return parts.map((part, index) => {
    const slug = slugDe(part.title);
    const exists = services.some((s) => s.slug === slug);
    const id = choices[index] ?? 0;
    const selected = candidates.find((s) => s.id === id);
    const goal = OFERTAS.find((offer) => offer.type === "Servicio" && offer.title === part.title)?.trainingGoal;
    const options = candidates.filter((s) => s.id === id || !Object.values(choices).includes(s.id));
    const error = id && !selected ? "Vuelve a elegir un servicio del área." :
      !id && exists ? "Ya existe una ficha con ese nombre. Elige un servicio o revisa el área." : "";
    const source = selected ? { service_id: selected.id } : {
      new_service: { title: part.title, slug, tools: part.tools, training_goal: goal },
    };
    const payload = { ...source, quantity: part.quantity ?? 1, unit: part.unit ?? "servicio", duration_months: part.duration_months ?? null };
    return { title: part.title, options, selected, exists, error, payload, goal };
  });
}

export function ArmarPaquete({ rows, onSelect, saving }: {
  rows: ReturnType<typeof prepararPartes>; onSelect: (index: number, id: number) => void; saving: boolean;
}) {
  const linked = rows.filter((row) => row.selected).length;
  const pending = rows.filter((row) => row.error).length;
  return (
    <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0" disabled={saving}>
      <legend className="mb-2 font-semibold">Servicios del paquete</legend>
      <p className="muted-small">Elige fichas del área o crea nuevas. Las nuevas quedan inactivas hasta tu revisión. Las existentes conservan su estado.</p>
      <p role="status" className="text-sm font-medium">{rows.length - linked - pending} por crear · {linked} por vincular{pending > 0 && " · " + pending + " por revisar"}</p>
      {rows.map(({ title, payload, selected, options, error, exists, goal }, i) => (
        <label className="form-field min-w-0" key={title}>
          {i + 1}. {title}
          <span className="muted-small">{payload.quantity} {payload.unit}{payload.duration_months ? " · " + payload.duration_months + " meses" : ""}</span>
          <select className="min-h-11 w-full min-w-0" aria-label={"Ficha de " + title} aria-invalid={!!error}
            value={selected?.id ?? 0} onChange={(event) => onSelect(i, Number(event.target.value))}>
            <option value={0}>{exists ? "Selecciona una ficha" : goal ? "Crear en formación" : "Crear ficha interna"}</option>
            {options.map((item) => <option key={item.id} value={item.id}>{item.title}{!item.active && " (inactivo)"}</option>)}
          </select>
          {error && <span className="form-error" role="alert">{error}</span>}
        </label>
      ))}
    </fieldset>
  );
}
