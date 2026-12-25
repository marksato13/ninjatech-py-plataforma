import { useMutation } from "@tanstack/react-query";
import { Network, Server, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { notifyError, notifySuccess } from "@/lib/alerts";
import { fijarEquipos, type Candidato, type EquipoProyecto, type VistaSeguimiento } from "@/lib/api/tracking";

import { trackingMutation, useTrackingCache, useTrackingSaving } from "./cache";

const DEVICE_STATUS: Record<string, { label: string; className: string }> = {
  online: { label: "En línea", className: "badge-active" },
  offline: { label: "Sin conexión", className: "badge-pending" },
  unknown: { label: "Sin datos", className: "badge-draft" },
};

function deviceIcon(type: string | null) {
  const name = (type ?? "").toLowerCase();
  if (name.includes("fire") || name.includes("fw")) return ShieldCheck;
  if (name.includes("switch") || name.includes("router") || name.includes("ap")) return Network;
  return Server;
}

export function LinkDevices({ view, candidates }: { view: VistaSeguimiento; candidates: Candidato[] }) {
  const { saveView } = useTrackingCache(view.id);
  const saving = useTrackingSaving(view.id);
  const [draft, setDraft] = useState<number[] | null>(null);
  const devices = candidates.filter((device) => draft === null ? device.linked : draft.includes(device.id))
    .map((device) => device.id);
  const save = useMutation({
    mutationKey: trackingMutation(view.id),
    mutationFn: () => fijarEquipos(view.id, devices),
    onSuccess: async (updated) => {
      await saveView(updated);
      setDraft(null);
      notifySuccess("Equipos actualizados");
    },
    onError: (error) => void notifyError("No se pudieron guardar los equipos", error.message),
  });

  return (
    <section className="tracking-section">
      <h4>Equipos vinculados</h4>
      {candidates.length === 0 ? (
        <p className="muted-small">Este cliente no tiene equipos registrados. Puedes registrarlos en Dispositivos.</p>
      ) : (
        <div>
          {candidates.map((device) => (
            <label key={device.id} className="tracking-check">
              <input type="checkbox" checked={devices.includes(device.id)} disabled={save.isPending}
                onChange={(event) => setDraft(event.target.checked
                  ? [...devices, device.id]
                  : devices.filter((id) => id !== device.id))} />
              <span>{device.hostname} <span className="muted-small">{device.vendor ?? device.type}</span></span>
            </label>
          ))}
          <button className="button button-ghost" type="button" disabled={saving || draft === null}
            onClick={() => save.mutate()}>
            {save.isPending ? "Guardando equipos…" : "Guardar equipos"}
          </button>
        </div>
      )}
    </section>
  );
}

export function ProjectDevices({ devices }: { devices: EquipoProyecto[] }) {
  return (
      <section className="tracking-section">
        <h3>Equipos del proyecto</h3>
        <ul className="tracking-list" role="list">
          {devices.map((device) => {
            const Icon = deviceIcon(device.type);
            const status = DEVICE_STATUS[device.status] ?? DEVICE_STATUS.unknown;
            return (
              <li key={device.id}>
                <Icon size={18} aria-hidden="true" />
                <div>
                  <strong>{device.hostname}</strong>
                  <p className="muted-small">{[device.vendor, device.model, device.type].filter(Boolean).join(" · ") || "Equipo"}</p>
                </div>
                <span className={`badge ${status.className}`}>{status.label}</span>
              </li>
            );
          })}
        </ul>
      </section>
  );
}
