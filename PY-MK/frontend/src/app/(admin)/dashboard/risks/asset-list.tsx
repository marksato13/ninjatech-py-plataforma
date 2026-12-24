"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Server, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { levelTone } from "@/components/ui/severity";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { deleteRiskAsset, type RiskAsset } from "@/lib/api";
import { confirmDelete, notifyError, notifySuccess } from "@/lib/alerts";
import { ASSET_TYPES } from "./asset-dialog";

const COLUMNS = "grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] max-[720px]:!grid-cols-1";

type Props = {
  assets: RiskAsset[];
  clientName: (id: number) => string;
  /** Riesgos de cada activo; sin dato mientras el mapa no se haya podido leer. */
  risksOf?: (assetId: number) => number;
  onEdit: (asset: RiskAsset) => void;
};

export function AssetList({ assets, clientName, risksOf, onEdit }: Props) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: deleteRiskAsset,
    onSuccess: () => {
      for (const key of ["risk-assets", "risk-heatmap", "risks"]) void queryClient.invalidateQueries({ queryKey: [key] });
      notifySuccess("Activo eliminado");
    },
    onError: (error) => notifyError("No se pudo eliminar el activo", error.message),
  });

  async function askAndRemove(asset: RiskAsset) {
    // El servidor borra en cascada sus riesgos y tratamientos: se dice antes, con la cifra.
    const count = risksOf?.(asset.id) ?? 0;
    const accepted = await confirmDelete({
      title: `¿Eliminar ${asset.name}?`,
      text: count === 0 ? "No tiene riesgos registrados. No se puede deshacer."
        : `También se eliminará${count === 1 ? " su riesgo" : `n sus ${count} riesgos`}, con su tratamiento y sus controles. No se puede deshacer.`,
    });
    if (accepted) remove.mutate(asset.id);
  }

  if (!assets.length) {
    return <EmptyState icon={Server} title="Aún no hay activos" description="Registra lo que hay que proteger. Cada riesgo parte de un activo." />;
  }
  return (
    <div className="table-like">
      <div className={`table-row table-head max-[720px]:!hidden ${COLUMNS}`}>
        <span>Activo</span><span>Tipo</span><span>Valor</span><span>Acciones</span>
      </div>
      {assets.map((asset) => (
        <div className={`table-row items-center ${COLUMNS}`} key={asset.id}>
          <span><strong>{asset.name}</strong><span className="muted-small block">{clientName(asset.client_id)}</span></span>
          <span>{ASSET_TYPES[asset.asset_type] ?? asset.asset_type}</span>
          <span><SeverityBadge tone={levelTone(asset.business_value)}>{asset.business_value}</SeverityBadge></span>
          <span className="panel-actions">
            <Button variant="icon" aria-label={`Editar ${asset.name}`} onClick={() => onEdit(asset)}><Pencil size={18} aria-hidden="true" /></Button>
            <Button variant="icon" aria-label={`Eliminar ${asset.name}`} disabled={!risksOf || remove.isPending}
              title={risksOf ? undefined : "Espera a que carguen sus riesgos"} onClick={() => void askAndRemove(asset)}>
              <Trash2 size={18} aria-hidden="true" />
            </Button>
          </span>
        </div>
      ))}
    </div>
  );
}
