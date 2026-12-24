"use client";

import { type FormEvent, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ScalePicker } from "@/components/ui/scale-picker";
import { levelTone } from "@/components/ui/severity";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { createRiskAsset, type RiskAsset, updateRiskAsset } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";

// El valor que viaja al backend se queda en ingles; solo cambia lo que se lee.
export const ASSET_TYPES: Record<string, string> = {
  information: "Información",
  hardware: "Hardware",
  software: "Software",
  service: "Servicio",
  people: "Personas",
  facility: "Instalaciones",
};

type Props = {
  /** Sin activo, es un alta. */
  asset?: RiskAsset;
  clients: { id: number; company_name: string }[];
  clientId?: number;
  onClose: () => void;
};

export function AssetDialog({ asset, clients, clientId, onClose }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    client_id: asset?.client_id ?? clientId ?? 0,
    name: asset?.name ?? "",
    asset_type: asset?.asset_type ?? "information",
    confidentiality: asset?.confidentiality ?? 3,
    integrity: asset?.integrity ?? 3,
    availability: asset?.availability ?? 3,
  });
  const save = useMutation({
    mutationFn: () => {
      const { client_id, ...data } = form;
      return asset ? updateRiskAsset(asset.id, data) : createRiskAsset({ client_id, ...data });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["risk-assets"] });
      notifySuccess(asset ? "Activo actualizado" : "Activo registrado");
      onClose();
    },
    onError: (error) => notifyError(asset ? "No se pudo actualizar el activo" : "No se pudo registrar el activo", error.message),
  });
  const value = Math.max(form.confidentiality, form.integrity, form.availability);
  const ready = Boolean(form.client_id && form.name.trim());

  function submit(event: FormEvent) {
    event.preventDefault();
    if (ready && !save.isPending) save.mutate();
  }

  return (
    <Modal isOpen size="advanced" title={asset ? `Editar ${asset.name}` : "Registrar un activo"}
      onClose={() => { if (!save.isPending) onClose(); }}
      footer={<>
        <Button variant="ghost" disabled={save.isPending} onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="risk-asset" disabled={!ready} loading={save.isPending}>
          {asset ? "Guardar cambios" : "Registrar activo"}
        </Button>
      </>}>
      <form id="risk-asset" className="form-grid" onSubmit={submit}>
        <p className="muted-small m-0">Lo que hay que proteger. Su valor es la mayor de sus tres notas.</p>
        <div className="form-grid form-grid--2">
          <label className="form-field">
            <span className="form-label">Cliente</span>
            <select className="input" required disabled={Boolean(asset)} value={form.client_id}
              onChange={(e) => setForm({ ...form, client_id: Number(e.target.value) })}>
              <option value={0} disabled>Elige un cliente</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">Tipo de activo</span>
            <select className="input" value={form.asset_type} onChange={(e) => setForm({ ...form, asset_type: e.target.value })}>
              {Object.entries(ASSET_TYPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        <label className="form-field">
          <span className="form-label">Nombre</span>
          <input className="input" required maxLength={200} placeholder="Ej.: Base de datos de facturación" value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <div className="form-grid form-grid--3">
          <ScalePicker label="Confidencialidad" value={form.confidentiality} onChange={(v) => setForm({ ...form, confidentiality: v })} />
          <ScalePicker label="Integridad" value={form.integrity} onChange={(v) => setForm({ ...form, integrity: v })} />
          <ScalePicker label="Disponibilidad" value={form.availability} onChange={(v) => setForm({ ...form, availability: v })} />
        </div>
        <p className="form-result" aria-live="polite">
          Valor del activo <strong>{value}</strong> <SeverityBadge tone={levelTone(value)} />
        </p>
      </form>
    </Modal>
  );
}
