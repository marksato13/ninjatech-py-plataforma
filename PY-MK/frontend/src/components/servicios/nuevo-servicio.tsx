"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { createService, type OfferType, type ServiceItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { SelectorArea, useAreasDisponibles } from "./areas";
import type { Oferta } from "./ofertas";
import { motivo, SERVICIO_VACIO, slugDe, type NuevoServicioForm } from "./datos";

/** Vive montado: cerrar sin querer conserva lo escrito hasta crear el servicio. */
export function NuevoServicio({ isOpen, canPublish, onClose, onCreated, oferta }: {
  isOpen: boolean; canPublish: boolean; onClose: () => void; onCreated: (service: ServiceItem) => void; oferta?: Oferta;
}) {
  const queryClient = useQueryClient();
  const areas = useAreasDisponibles(isOpen);
  const kinds: Record<Oferta["type"], OfferType> = { Servicio: "service", Solución: "solution", Producto: "product", Paquete: "package" };
  const [form, setForm] = useState<NuevoServicioForm>(() => oferta ? {
    ...SERVICIO_VACIO,
    active: !oferta.trainingGoal,
    title: oferta.title,
    category: [oferta.type, oferta.area].join(" · "),
    summary: oferta.summary,
    description: oferta.includes.map((item) => "• " + item).join("\n"),
    price_label: "A cotizar",
    is_public: false,
  } : SERVICIO_VACIO);
  const [saving, setSaving] = useState(false);
  const cambia = (cambio: Partial<NuevoServicioForm>) => setForm((actual) => ({ ...actual, ...cambio }));
  const slug = slugDe(form.title);
  const listo = form.title.trim().length >= 2 && slug.length >= 2 && (!form.areaId || areas.disponible(form.areaId));

  async function crear() {
    if (saving || !listo) return;
    setSaving(true);
    try {
      const created = await createService({
        title: form.title.trim(), slug,
        ...(oferta ? { offer_type: kinds[oferta.type], tools: oferta.tools ?? [],
          ...(oferta.trainingGoal ? { readiness: "training", training_goal: oferta.trainingGoal } : {}) } : {}),
        area_id: form.areaId ? Number(form.areaId) : null,
        category: form.category.trim() || null,
        summary: form.summary.trim() || null,
        description: form.description.trim() || null,
        price_label: form.price_label.trim() || null,
        is_public: form.is_public,
        active: form.active,
      });
      queryClient.setQueryData<ServiceItem[]>(QK.services(), (prev = []) => [...prev, created]);
      void queryClient.invalidateQueries({ queryKey: QK.openRevisions() });
      void queryClient.invalidateQueries({ queryKey: QK.managedHighlights() });
      notifySuccess("Servicio creado", form.is_public && !created.is_public ? "Queda interno hasta que un superadministrador lo publique." : undefined);
      setForm(SERVICIO_VACIO);
      onCreated(created);
    } catch (err) {
      if (form.areaId) areas.recargar();
      notifyError("No se pudo crear el servicio", motivo(err, "Revisa tu conexión y vuelve a intentarlo. Lo escrito se conserva."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} title={oferta ? "Preparar ficha interna" : "Nuevo servicio"} onClose={() => { if (!saving) onClose(); }}>
      <div className="entity-form">
        <label className="form-field">Nombre del servicio *
          <input required minLength={2} maxLength={120} value={form.title} onChange={(e) => cambia({ title: e.target.value })} />
          {form.title.trim().length >= 2 && slug.length < 2 && <span className="form-error" role="alert">Incluye al menos dos letras o números.</span>}
        </label>
        {isOpen && <SelectorArea areas={areas} value={form.areaId} onChange={(areaId) => cambia({ areaId })} optional />}
        <label className="form-field">Categoría (opcional)
          <input maxLength={80} value={form.category} onChange={(e) => cambia({ category: e.target.value })} />
        </label>
        <label className="form-field">Resumen (opcional)
          <input maxLength={255} value={form.summary} onChange={(e) => cambia({ summary: e.target.value })} />
        </label>
        <label className="form-field">Descripción (opcional)
          <textarea maxLength={1000} rows={4} value={form.description} onChange={(e) => cambia({ description: e.target.value })} />
        </label>
        <label className="form-field">Precio referencial (opcional)
          <input maxLength={80} value={form.price_label} onChange={(e) => cambia({ price_label: e.target.value })} />
        </label>
        {oferta?.trainingGoal && <p><strong>En formación · Solo interno.</strong> {oferta.trainingGoal}</p>}
        <div className="flex flex-wrap gap-4 py-1">
          <label className="toggle-switch">
            <input type="checkbox" disabled={!!oferta?.trainingGoal} checked={form.active} onChange={(e) => cambia({ active: e.target.checked })} />
            <span className="toggle-track"><span className="toggle-thumb" /></span>
            <span className="text-sm">{form.active ? "Activo" : "Inactivo"}</span>
          </label>
          <label className="toggle-switch">
            <input type="checkbox" disabled={!!oferta?.trainingGoal} checked={form.is_public} onChange={(e) => cambia({ is_public: e.target.checked })} />
            <span className="toggle-track"><span className="toggle-thumb" /></span>
            <span className="text-sm">{!form.is_public ? "Solo interno" : canPublish ? "Público en /servicios" : "Público cuando se apruebe"}</span>
          </label>
        </div>
        <div className="form-actions">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button loading={saving} disabled={!listo} onClick={crear}>Crear servicio</Button>
        </div>
      </div>
    </Modal>
  );
}
