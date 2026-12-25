"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FolderPlus } from "lucide-react";
import { useCommercialAccess } from "@/components/commercial/access";
import { Button } from "@/components/ui/button";
import { DateLabel } from "@/components/ui/date-label";
import { updateServiceRequestStatus, type ServiceItem, type ServiceRequestItem } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { motivo } from "./datos";

export function TablaSolicitudes({ requests, serviceMap, serviceName, requestId, canConvert, asignar, onConvert }: {
  requests: ServiceRequestItem[]; serviceMap: Map<number, ServiceItem>; serviceName: (id: number) => string; requestId: string;
  canConvert: boolean; asignar: (id: number) => ReactNode; onConvert: (request: ServiceRequestItem) => void;
}) {
  const { canWrite, canRead } = useCommercialAccess();
  const canManage = canWrite("services");
  const queryClient = useQueryClient();
  const [updating, setUpdating] = useState(false);

  async function cambiarEstado(req: ServiceRequestItem, status: string) {
    if (!canManage || updating || req.project_id) return;
    setUpdating(true);
    try {
      const updated = await updateServiceRequestStatus(req.id, status);
      queryClient.setQueryData<ServiceRequestItem[]>(QK.serviceRequests(), (prev = []) => prev.map((r) => r.id === req.id ? updated : r));
      notifySuccess("Estado actualizado");
    } catch (err) {
      notifyError("No se pudo actualizar", motivo(err, "Revisa tu conexión y vuelve a intentarlo."));
    } finally {
      void queryClient.invalidateQueries({ queryKey: QK.serviceRequests() });
      setUpdating(false);
    }
  }

  return (
    <div className="data-table min-w-0">
      <table className="[overflow-wrap:anywhere]">
        <caption className="sr-only">Solicitudes recibidas</caption>
        <thead className="max-[1260px]:sr-only"><tr>
          <th scope="col">Solicitante</th><th scope="col">Servicio</th><th scope="col">Estado</th>
          <th scope="col">Fecha</th>{(canManage || canRead("projects")) && <th scope="col">Seguimiento</th>}
        </tr></thead>
        <tbody>{requests.map((req) => {
          const open = !req.project_id && (req.status === "NEW" || req.status === "REVIEW");
          return (
            <tr key={req.id}>
              <td><strong>#{req.id} · {req.requester_name}</strong><div className="muted-small">{req.requester_email}</div></td>
              <td>
                {serviceName(req.service_id)}
                {req.message && <details className="mt-1" open={!!requestId}><summary className="cursor-pointer">Mensaje<span className="sr-only"> de la solicitud #{req.id}</span></summary>
                  <p className="whitespace-pre-line">{req.message}</p>
                </details>}
              </td>
              <td data-label="Estado">
                {req.status === "NEW" ? <span className="badge badge-pending">Nueva</span>
                  : req.status === "REVIEW" ? <span className="badge badge-draft">En revisión</span>
                  : <span className="badge badge-archived">{req.status === "CLOSED" ? "Cerrada" : req.status}</span>}
              </td>
              <td data-label="Fecha"><DateLabel value={req.created_at} /></td>
              {(canManage || canRead("projects")) && <td>
                <div className="flex flex-wrap gap-2" role="group" aria-label={`Seguimiento de la solicitud #${req.id}`}>
                  {req.project_id && canRead("projects") && (
                    <Link href={`/dashboard/projects/${req.project_id}`} className="underline">Proyecto #{req.project_id}</Link>
                  )}
                  {canManage && !req.project_id && req.status === "CLOSED" && <Button className="button-sm" variant="ghost" disabled={updating}
                    onClick={() => cambiarEstado(req, "REVIEW")}>Reabrir</Button>}
                  {canManage && open && <>
                    {req.status === "NEW" && <Button className="button-sm" variant="secondary" disabled={updating}
                      onClick={() => cambiarEstado(req, "REVIEW")}>Revisar</Button>}
                    {asignar(req.service_id)}
                    {canConvert && serviceMap.get(req.service_id)?.area_id && (
                      <Button className="button-sm" disabled={updating} onClick={() => onConvert(req)}>
                        <FolderPlus size={16} aria-hidden="true" /> Convertir en proyecto
                      </Button>
                    )}
                    <Button className="button-sm" variant="ghost" disabled={updating} onClick={() => cambiarEstado(req, "CLOSED")}>Cerrar</Button>
                  </>}
                </div>
              </td>}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
