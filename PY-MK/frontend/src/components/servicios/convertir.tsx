"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { convertServiceRequest, getClients, getProjectTypes, type ServiceRequestItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { motivo } from "./datos";

/** Se monta por solicitud (`key`): cerrar y volver a la misma conserva lo escrito. */
export function ConvertirSolicitud({ request, serviceName, isOpen, onClose }: {
  request: ServiceRequestItem; serviceName: string; isOpen: boolean; onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ project_type_id: "", client_id: "", name: "" });
  const [saving, setSaving] = useState(false);
  const pideCliente = !request.client_id;
  const types = useQuery({ queryKey: QK.projectTypes(), queryFn: getProjectTypes, enabled: isOpen });
  const clients = useQuery({ queryKey: QK.clients(), queryFn: getClients, enabled: isOpen && pideCliente });
  const activos = types.data?.filter((t) => t.is_active) ?? [];
  const nombre = form.name.trim();
  const nombreCorto = !!nombre && nombre.length < 3;
  const listo = activos.some((t) => t.id === Number(form.project_type_id)) && !nombreCorto
    && (!pideCliente || !!clients.data?.some((c) => c.id === Number(form.client_id)));
  const sinTipos = types.isError && !types.data;
  const sinClientes = pideCliente && clients.isError && !clients.data;

  async function convertir() {
    if (saving || !listo) return;
    setSaving(true);
    try {
      const updated = await convertServiceRequest(request.id, {
        project_type_id: Number(form.project_type_id),
        client_id: pideCliente ? Number(form.client_id) : null,
        name: nombre || null,
      });
      queryClient.setQueryData<ServiceRequestItem[]>(QK.serviceRequests(), (prev = []) => prev.map((r) => r.id === updated.id ? updated : r));
      void queryClient.invalidateQueries({ queryKey: QK.projects() });
      void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      notifySuccess("Proyecto creado", `La solicitud quedó enlazada al proyecto #${updated.project_id}.`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && [404, 409].includes(err.status)) {
        void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
        void types.refetch();
      }
      notifyError("No se pudo convertir", motivo(err, "Revisa tu conexión y vuelve a intentarlo. Lo elegido se conserva."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} title="Convertir solicitud en proyecto" onClose={() => { if (!saving) onClose(); }}>
      <div className="entity-form">
        <p className="muted-small m-0">
          {request.requester_name} pidió <strong>{serviceName}</strong>.
          El proyecto se crea en planificación, con el área del servicio, y la solicitud queda cerrada y enlazada.
        </p>
        {(sinTipos || sinClientes) && <p role="alert">No se pudo cargar la información del proyecto.{" "}
          <Button variant="link" onClick={() => { if (sinTipos) void types.refetch(); if (sinClientes) void clients.refetch(); }}>Reintentar</Button></p>}
        {types.data && !activos.length && <p role="status">No hay tipos de proyecto activos.</p>}
        {pideCliente && clients.data && !clients.data.length && <p role="status">Registra primero al cliente en Comercial.</p>}
        <label className="form-field">Tipo de proyecto *
          <select value={form.project_type_id} onChange={(e) => setForm((f) => ({ ...f, project_type_id: e.target.value }))}>
            <option value="">{types.data ? "Elige un tipo" : sinTipos ? "No disponible" : "Cargando…"}</option>
            {activos.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {pideCliente && <label className="form-field">Cliente *
          <select value={form.client_id} onChange={(e) => setForm((f) => ({ ...f, client_id: e.target.value }))}>
            <option value="">{clients.data ? "Elige un cliente" : sinClientes ? "No disponible" : "Cargando…"}</option>
            {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
          <span className="muted-small">La solicitud llegó del formulario público: indica a qué cliente pertenece.</span>
        </label>}
        <label className="form-field">Nombre del proyecto (opcional)
          <input value={form.name} maxLength={160} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          {nombreCorto && <span className="form-error" role="alert">Usa al menos tres caracteres o déjalo vacío.</span>}
        </label>
        <div className="form-actions">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button loading={saving} disabled={!listo} onClick={convertir}>Crear proyecto</Button>
        </div>
      </div>
    </Modal>
  );
}
