"use client";

import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { ChipPicker } from "@/components/ui/chip-picker";
import { Modal } from "@/components/ui/modal";
import { ScalePicker } from "@/components/ui/scale-picker";
import { riskTone } from "@/components/ui/severity";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { createRisk, getRiskAssets, type RiskCatalogItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";

const chip = (item: RiskCatalogItem) => ({ id: item.id, code: item.code, name: item.name, group: item.category });

type Props = {
  clients: { id: number; company_name: string }[];
  clientId?: number;
  threats: RiskCatalogItem[];
  vulnerabilities: RiskCatalogItem[];
  onClose: () => void;
};

export function RiskDialog({ clients, clientId, threats, vulnerabilities, onClose }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    client_id: clientId ?? 0, asset_id: 0, title: "", likelihood: 3, impact: 3,
    threat_ids: [] as number[], vulnerability_ids: [] as number[],
  });
  const assets = useQuery({
    queryKey: QK.riskAssets(form.client_id || undefined),
    queryFn: () => getRiskAssets(form.client_id),
    enabled: form.client_id > 0,
  });
  const save = useMutation({
    mutationFn: () => createRisk(form),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["risk-heatmap"] });
      void queryClient.invalidateQueries({ queryKey: ["risks"] });
      notifySuccess("Riesgo registrado");
      onClose();
    },
    onError: (error) => notifyError("No se pudo registrar el riesgo", error.message),
  });
  const ready = Boolean(form.client_id && form.asset_id && form.title.trim());
  const inherent = form.likelihood * form.impact;

  function toggle(field: "threat_ids" | "vulnerability_ids", id: number) {
    setForm((old) => ({ ...old, [field]: old[field].includes(id) ? old[field].filter((v) => v !== id) : [...old[field], id] }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (ready && !save.isPending) save.mutate();
  }

  return (
    <Modal isOpen size="advanced" title="Registrar un riesgo" onClose={() => { if (!save.isPending) onClose(); }}
      footer={<>
        <Button variant="ghost" disabled={save.isPending} onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="risk-new" disabled={!ready} loading={save.isPending}>Registrar riesgo</Button>
      </>}>
      <form id="risk-new" className="form-grid" onSubmit={submit}>
        <p className="muted-small m-0">Qué le puede pasar a un activo, qué tan probable es y cuánto dolería.</p>
        <div className="form-grid form-grid--2">
          <label className="form-field">
            <span className="form-label">Cliente</span>
            <select className="input" required value={form.client_id}
              onChange={(e) => setForm({ ...form, client_id: Number(e.target.value), asset_id: 0 })}>
              <option value={0} disabled>Elige un cliente</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">Activo</span>
            <select className="input" required disabled={!assets.data?.length} value={form.asset_id}
              onChange={(e) => setForm({ ...form, asset_id: Number(e.target.value) })}>
              <option value={0} disabled>
                {!form.client_id ? "Primero elige un cliente" : assets.isError ? "No se pudieron cargar los activos"
                  : assets.isPending ? "Cargando activos…" : assets.data.length ? "Elige un activo" : "Este cliente no tiene activos"}
              </option>
              {assets.data?.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
            </select>
          </label>
        </div>
        <label className="form-field">
          <span className="form-label">Título</span>
          <input className="input" required placeholder="Ej.: Pérdida de datos por ransomware" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </label>
        <div className="form-grid form-grid--2">
          <ScalePicker label="Probabilidad" ends={["Rara", "Casi segura"]} value={form.likelihood} onChange={(v) => setForm({ ...form, likelihood: v })} />
          <ScalePicker label="Impacto" ends={["Leve", "Grave"]} value={form.impact} onChange={(v) => setForm({ ...form, impact: v })} />
        </div>
        <ChipPicker label="Amenazas" options={threats.map(chip)} selected={form.threat_ids}
          onToggle={(id) => toggle("threat_ids", id)} emptyText="Ninguna amenaza coincide." />
        <ChipPicker label="Vulnerabilidades" options={vulnerabilities.map(chip)} selected={form.vulnerability_ids}
          onToggle={(id) => toggle("vulnerability_ids", id)} emptyText="Ninguna vulnerabilidad coincide." />
        <p className="form-result" aria-live="polite">
          Riesgo inherente <strong>{form.likelihood} × {form.impact} = {inherent}</strong> <SeverityBadge tone={riskTone(inherent)} />
        </p>
      </form>
    </Modal>
  );
}
