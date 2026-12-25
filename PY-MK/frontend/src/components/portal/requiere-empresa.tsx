"use client";

import { useQuery } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { getMisMenus } from "@/lib/api";
import { QK } from "@/lib/query-keys";

/**
 * Una cuenta de cliente sin empresa no tiene nada que consultar y el servidor
 * rechaza lo que envíe. Se dice antes de que rellene un formulario en vano.
 */
export function RequiereEmpresa({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data } = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000 });
  if (data?.has_company !== false || pathname.startsWith("/portal/profile")) return <>{children}</>;
  return (
    <EmptyState
      icon={Building2}
      title="Tu cuenta aún no está vinculada a una empresa"
      description="Pide a tu contacto de Ninja Tech que la vincule. Después verás aquí tus proyectos, documentos y tickets."
    >
      <Link className="button button-secondary" href="/portal/profile">Ver mi perfil</Link>
    </EmptyState>
  );
}
