"use client";

import { useQuery } from "@tanstack/react-query";

import { getMisLineas } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";

/** Sin líneas, el servidor no deja a un administrador registrar ni ver nada: se le dice qué pedir. */
export function AvisoSinLineas() {
  const esAdmin = getStoredUser()?.role === "admin";
  const { data } = useQuery({
    queryKey: QK.misLineas(),
    queryFn: getMisLineas,
    enabled: esAdmin,
    staleTime: 60_000,
  });
  if (!esAdmin || !data || data.length > 0) return null;
  return (
    <div className="state-panel" role="status">
      <p>
        <strong>Todavía no tienes líneas de negocio.</strong> Mientras tanto no podrás registrar clientes ni proyectos.
        Pide al super admin que te las asigne en Configuración, Líneas y accesos.
      </p>
    </div>
  );
}
