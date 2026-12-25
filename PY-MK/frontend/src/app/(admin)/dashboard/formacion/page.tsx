"use client";

import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { getMisMenus } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { rutaDisponible } from "@/lib/capsulas";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { TRAINING_PATH, usePendingApprovals } from "@/lib/hooks/use-pending-approvals";
import { QK } from "@/lib/query-keys";
import { MatrizEquipo } from "@/components/formacion/matriz-equipo";
import { MisCertificaciones } from "@/components/formacion/mis-certificaciones";
import { MiNivel } from "@/components/formacion/mi-nivel";
import { MisSkills } from "@/components/formacion/mis-skills";
import { NivelesEquipo } from "@/components/formacion/niveles-equipo";
import { RutasEstudio } from "@/components/formacion/rutas-estudio";
import { Tecnologias } from "@/components/formacion/tecnologias";
import { Validar } from "@/components/formacion/validar";
import { LoadingState } from "@/components/ui/query-state";

type Pestania = "certificaciones" | "skills" | "tecnologias" | "rutas" | "nivel" | "niveles" | "validar" | "equipo";

/**
 * Formacion: las credenciales del equipo, no un aula.
 *
 * Los cursos se toman en la plataforma de cada fabricante (Fortinet, Cisco, AWS...).
 * Aqui se registra el resultado, se adjunta el certificado, el super admin lo
 * valida y el cliente ve al personal certificado en sus proyectos.
 */
function Formacion() {
  const user = getStoredUser();
  const esAdmin = user?.role === "admin" || user?.role === "super_admin";
  const esSuper = user?.role === "super_admin";
  const { tienePermiso, nivelDeRuta } = useMiAcceso();
  const access = nivelDeRuta(TRAINING_PATH);
  const puedeValidarCertificaciones = tienePermiso("training.verify_certifications") && access === "write";
  const client = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const menus = useQuery({ queryKey: QK.navMe(), queryFn: getMisMenus, staleTime: 60_000 });
  const { count, retry } = usePendingApprovals(user, menus);
  const personalId = user && Number.isSafeInteger(user.id) && user.id > 0 && (esAdmin || user.role === "collaborator")
    && menus.isSuccess && !menus.isPlaceholderData && menus.data.role === user.role
    && menus.data.staff?.includes(TRAINING_PATH) && !menus.data.blocked.includes(TRAINING_PATH)
    && rutaDisponible(TRAINING_PATH) && (access === "read" || access === "write") ? user.id : undefined;
  const batchViewer = esAdmin && access === "write" ? personalId : undefined;

  const pestanias: { id: Pestania; label: string; visible: boolean }[] = [
    { id: "certificaciones", label: "Mis certificaciones", visible: true },
    { id: "skills", label: "Mis skills", visible: true },
    { id: "tecnologias", label: "Tecnologías", visible: true },
    { id: "rutas", label: "Rutas de estudio", visible: true },
    { id: "nivel", label: "Mi nivel", visible: user?.role === "collaborator" },
    { id: "niveles", label: "Niveles", visible: esAdmin },
    {
      id: "validar",
      label: count ? `Validar (${count})` : "Validar",
      visible: esAdmin,
    },
    { id: "equipo", label: "Equipo", visible: esAdmin },
  ];
  const visibles = pestanias.filter((p) => p.visible);
  const pedida = params.get("tab") as Pestania | null;
  const activa: Pestania = visibles.some((p) => p.id === pedida) ? (pedida as Pestania) : "certificaciones";

  const ir = (id: Pestania) => {
    const q = new URLSearchParams(params.toString());
    if (id === "certificaciones") q.delete("tab");
    else q.set("tab", id);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Formación</h2>
        </div>
      </div>

      <div className="tab-list" role="tablist" aria-label="Secciones de formación">
        {visibles.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            id={`tab-${p.id}`}
            aria-selected={activa === p.id}
            aria-controls={`panel-${p.id}`}
            className={`tab ${activa === p.id ? "tab-active" : ""}`}
            onClick={() => ir(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${activa}`} aria-labelledby={`tab-${activa}`}>
        {(activa === "skills" || activa === "certificaciones") && personalId === undefined && (
          menus.isPending ? <p role="status">Verificando acceso a Formación…</p> :
          <p role="alert">No se pudo verificar el acceso a tus registros de Formación.{" "}
            <button className="button button-secondary button-sm" type="button" onClick={() => {
              void menus.refetch();
              void client.invalidateQueries({ queryKey: QK.myAccess() });
            }}>Reintentar</button>
          </p>
        )}
        {activa === "certificaciones" && personalId !== undefined && (
          <MisCertificaciones key={`${personalId}-${access}`} userId={personalId} canWrite={access === "write"} />
        )}
        {activa === "skills" && personalId !== undefined && (
          <MisSkills key={`${personalId}-${access}`} userId={personalId} canWrite={access === "write"} />
        )}
        {activa === "tecnologias" && <Tecnologias />}
        {activa === "rutas" &&<RutasEstudio userId={user?.id} />}
        {activa === "nivel" && <MiNivel />}
        {activa === "niveles" && esAdmin && <NivelesEquipo puedeCorregir={esSuper} />}
        {activa === "validar" && retry && (
          <p className="muted-small" role="status">
            No se pudo actualizar el total de validaciones pendientes.{" "}
            <button type="button" className="button button-secondary button-sm" onClick={() => void retry()}>
              Reintentar
            </button>
          </p>
        )}
        {activa === "validar" && esAdmin && (
          <Validar
            key={`${user.id}-${user.role}-${batchViewer}-${puedeValidarCertificaciones}`}
            batchViewer={batchViewer}
            puedeValidar={esSuper}
            puedeValidarCertificaciones={puedeValidarCertificaciones}
          />
        )}
        {activa === "equipo" && esAdmin && <MatrizEquipo />}
      </div>
    </section>
  );
}

export default function FormacionPage() {
  return (
    <Suspense fallback={<LoadingState>Cargando…</LoadingState>}>
      <Formacion />
    </Suspense>
  );
}
