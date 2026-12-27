import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createSupportTicket, getClientSystems, type DashboardClient, type DashboardUser, type TicketKind } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getSeverityLabel } from "@/lib/labels";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { motivo, PRIORIDADES } from "./datos";

const VACIO = { client_id: "", title: "", priority: "medium", category: "support", assigned_to: "", description: "", kind: "incidencia" as TicketKind, system_id: "" };

type Props = {
  abierto: boolean;
  onCerrar: () => void;
  onCreado: () => void;
  clientes: DashboardClient[];
  usuarios: DashboardUser[];
  esAdmin: boolean;
};

/**
 * Alta de un ticket. Queda montada aunque el diálogo esté cerrado, así lo escrito se conserva
 * si falla el guardado o si se cierra sin querer. Solo se vacía al crear.
 */
export function AltaTicket({ abierto, onCerrar, onCreado, clientes, usuarios, esAdmin }: Props) {
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (cambio: Partial<typeof VACIO>) => setForm((current) => ({ ...current, ...cambio }));
  // 35-P-03: incidencias (algo falla) y solicitudes de cambio (algo nuevo sobre un sistema).
  const { data: sistemas } = useQuery({
    queryKey: QK.clientSystems(Number(form.client_id) || undefined),
    queryFn: () => getClientSystems(Number(form.client_id)),
    enabled: abierto && !!form.client_id,
  });
  const listos = Boolean(form.client_id && form.title.trim()) && (form.kind !== "cambio" || Boolean(form.system_id));

  async function guardar() {
    if (!listos || guardando) return;
    setGuardando(true);
    try {
      await createSupportTicket({
        client_id: Number(form.client_id), title: form.title, description: form.description || null, category: form.category,
        priority: form.priority, assigned_to: form.assigned_to ? Number(form.assigned_to) : null, kind: form.kind,
        system_id: form.system_id ? Number(form.system_id) : null,
      });
      notifySuccess(form.kind === "cambio" ? "Solicitud de cambio creada" : "Ticket creado");
      setForm((current) => ({ ...current, title: "", description: "", system_id: "" }));
      onCreado();
      onCerrar();
    } catch (err) {
      notifyError("No se pudo crear", motivo(err));
    } finally {
      setGuardando(false);
    }
  }

  const hayActivos = (sistemas?.systems ?? []).filter((s) => s.status !== "retirado");
  return (
    <Modal isOpen={abierto} title="Crear ticket" onClose={() => { if (!guardando) onCerrar(); }}>
      <div className="entity-form">
        <label>Cliente
          <select value={form.client_id} onChange={(e) => cambiar({ client_id: e.target.value, system_id: "" })}>
            <option value="">Elige un cliente</option>
            {clientes.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
          </select>
        </label>
        <label>Tipo
          <select value={form.kind} onChange={(e) => cambiar({ kind: e.target.value as TicketKind })}>
            <option value="incidencia">Incidencia: algo falla</option>
            <option value="cambio">Solicitud de cambio: algo nuevo sobre un sistema</option>
          </select>
        </label>
        {form.client_id ? (
          <label>{form.kind === "cambio" ? "Sistema sobre el que se pide el cambio" : "Sistema afectado (opcional)"}
            <select value={form.system_id} onChange={(e) => cambiar({ system_id: e.target.value })}>
              <option value="">{hayActivos.length > 0 ? "Elige un sistema" : "El cliente no tiene sistemas registrados"}</option>
              {hayActivos.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        ) : null}
        <label>Título
          <input value={form.title} maxLength={255} onChange={(e) => cambiar({ title: e.target.value })} />
        </label>
        <label>Descripción
          <textarea value={form.description} rows={4} onChange={(e) => cambiar({ description: e.target.value })} />
        </label>
        <label>Prioridad
          <select value={form.priority} onChange={(e) => cambiar({ priority: e.target.value })}>
            {PRIORIDADES.map((item) => <option key={item} value={item}>{getSeverityLabel(item)}</option>)}
          </select>
        </label>
        <label>Categoría
          <select value={form.category} onChange={(e) => cambiar({ category: e.target.value })}>
            <option value="support">Soporte</option><option value="incident">Incidente</option><option value="request">Solicitud</option><option value="maintenance">Mantenimiento</option>
          </select>
        </label>
        {esAdmin && (
          <label>Responsable
            <select value={form.assigned_to} onChange={(e) => cambiar({ assigned_to: e.target.value })}>
              <option value="">Sin asignar</option>
              {usuarios.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </select>
          </label>
        )}
        <button className="button button-primary" type="button" disabled={!listos || guardando} onClick={guardar}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </Modal>
  );
}
