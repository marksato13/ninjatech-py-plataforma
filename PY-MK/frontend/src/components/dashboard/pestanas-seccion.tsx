"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { getMisMenus } from "@/lib/api";
import { rutaDisponible } from "@/lib/capsulas";
import { useModo } from "@/lib/modo";
import { QK } from "@/lib/query-keys";
import { pestanasDe } from "@/lib/secciones";

/** Enlaces entre las pantallas de una misma opción del menú. Son páginas, no paneles: por eso es un `nav`. */
export function PestanasSeccion() {
  const pathname = usePathname();
  const modo = useModo();
  const { data, isSuccess } = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000 });
  const seccion = isSuccess ? pestanasDe(pathname, data, modo, rutaDisponible) : null;
  if (!seccion) return null;
  return (
    <nav className="tab-list section-tabs" aria-label={`Secciones de ${seccion.label}`}>
      {seccion.pantallas.map(({ href, label }) => {
        const actual = href === pathname;
        return (
          <Link key={href} href={href} className={actual ? "tab tab-active" : "tab"} aria-current={actual ? "page" : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
