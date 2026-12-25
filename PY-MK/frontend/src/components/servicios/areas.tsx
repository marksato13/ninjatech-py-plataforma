"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCommercialAccess } from "@/components/commercial/access";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { assignServiceArea, getAreas, getMisMenus, type ServiceItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { NOMBRE_MODO } from "@/lib/modo";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";
import { motivo } from "./datos";

/** Áreas activas que esta persona puede elegir, según las líneas de su menú. */
export function useAreasDisponibles(enabled: boolean) {
  const { viewer } = useCommercialAccess();
  const areas = useQuery({ queryKey: QK.areas(), queryFn: getAreas, enabled });
  const menus = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000, enabled });
  const familias = menus.data?.role === viewer.role ? menus.data.families : undefined;
  const activas = familias && areas.data ? areas.data.filter((a) =>
    a.is_active && (!a.business_line || familias.includes(a.business_line))) : [];
  return {
    activas,
    falla: (areas.isError && !areas.data) || (menus.isError && !menus.data),
    cargando: areas.isPending || menus.isPending,
    disponible: (id: string) => activas.some((area) => area.id === Number(id)),
    recargar: () => { void areas.refetch(); void menus.refetch(); },
  };
}

export function SelectorArea({ areas, value, onChange, optional = false }: {
  areas: ReturnType<typeof useAreasDisponibles>; value: string; onChange: (id: string) => void; optional?: boolean;
}) {
  if (areas.falla) return (
    <div role="alert">No se pudieron cargar las áreas. <Button variant="link" onClick={areas.recargar}>Reintentar</Button></div>
  );
  if (areas.cargando) return <Skeleton label="Cargando áreas" />;
  if (!areas.activas.length) return <p role="status">No hay áreas activas disponibles para tu perfil. Para convertir solicitudes se necesita una.</p>;
  return (
    <label className="form-field">Área del servicio {optional ? "(opcional)" : "*"}
      <select required={!optional} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{optional ? "Asignar después" : "Selecciona un área"}</option>
        {areas.activas.map((area) => <option key={area.id} value={area.id}>
          {area.name}{area.business_line && ` · ${NOMBRE_MODO[area.business_line]}`}
        </option>)}
      </select>
      {optional && !value && <span className="muted-small">Puedes asignarla antes de convertir una solicitud en proyecto.</span>}
    </label>
  );
}

export function AsignarArea({ service, onClose }: { service: ServiceItem; onClose: () => void }) {
  const queryClient = useQueryClient();
  const areas = useAreasDisponibles(true);
  const [areaId, setAreaId] = useState("");
  const [saving, setSaving] = useState(false);

  async function guardar() {
    if (saving || !areas.disponible(areaId)) return;
    setSaving(true);
    try {
      const saved = await assignServiceArea(service.id, Number(areaId));
      queryClient.setQueryData<ServiceItem[]>(QK.services(), (rows) => rows?.map((row) => row.id === saved.id ? saved : row));
      void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      void queryClient.invalidateQueries({ queryKey: QK.services() });
      notifySuccess("Área asignada", `${saved.title} quedó en ${areas.activas.find((a) => a.id === saved.area_id)?.name ?? "el área elegida"}.`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        void queryClient.invalidateQueries({ queryKey: QK.services() });
        void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      }
      areas.recargar();
      notifyError("No se pudo asignar el área", motivo(err, "Comprueba que el área esté activa y vuelve a intentarlo."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen size="simple" title="Asignar área" onClose={() => { if (!saving) onClose(); }}>
      <div className="entity-form">
        <p>El área se asigna una sola vez a <strong>{service.title}</strong> y se usará en todas sus solicitudes.</p>
        <SelectorArea areas={areas} value={areaId} onChange={setAreaId} />
        <div className="form-actions">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button loading={saving} disabled={!areas.disponible(areaId)} onClick={guardar}>Guardar área</Button>
        </div>
      </div>
    </Modal>
  );
}
