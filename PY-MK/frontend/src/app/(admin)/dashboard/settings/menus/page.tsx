"use client";

import { formatDashboardModuleLabel } from "@/lib/role-utils";

import { type CSSProperties, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  CambioMenu,
  ConfigMenus,
  OpcionMenu,
  Superficie,
  getConfigMenus,
  saveConfigMenus,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";

const SUPERFICIES: { id: Superficie; titulo: string; ayuda: string }[] = [
  { id: "public", titulo: "Sitio web", ayuda: "La barra que ve cualquier visitante, sin iniciar sesión." },
  { id: "staff", titulo: "Panel del equipo", ayuda: "El menú lateral de /dashboard." },
  { id: "portal", titulo: "Portal", ayuda: "El menú lateral de /portal, para clientes y aliados." },
];

const AUDIENCIA: Record<string, string> = {
  visitor: "Visitante",
  super_admin: "Super admin",
  admin: "Admin",
  collaborator: "Carnalito",
  client: "Cliente",
  partner: "Aliado",
};

const clave = (s: Superficie, c: string, a: string) => `${s}|${c}|${a}`;

export default function MenusPage() {
  const user = getStoredUser();
  const esSuperAdmin = user?.role === "super_admin";
  const qc = useQueryClient();
  const [superficie, setSuperficie] = useState<Superficie>("staff");
  // Solo lo que el usuario ha tocado respecto a lo guardado: clave -> visible.
  const [cambios, setCambios] = useState<Record<string, boolean>>({});

  const { data, isLoading, error } = useQuery({
    queryKey: QK.navConfig(),
    queryFn: getConfigMenus,
    enabled: esSuperAdmin,
  });

  const guardar = useMutation({
    mutationFn: (lote: CambioMenu[]) => saveConfigMenus(lote),
    onSuccess: (nueva: ConfigMenus) => {
      qc.setQueryData(QK.navConfig(), nueva);
      // Los menus que se pintan leen de aqui: que se enteren ya.
      qc.invalidateQueries({ queryKey: QK.navMe() });
      setCambios({});
      notifySuccess("Menús guardados", "Los cambios se ven al recargar cada pantalla.");
    },
    onError: (e: unknown) =>
      notifyError("No se pudo guardar", e instanceof Error ? e.message : undefined),
  });

  const actual = data?.superficies[superficie];

  function efectivo(o: OpcionMenu, aud: string): boolean {
    const k = clave(superficie, o.clave, aud);
    return k in cambios ? cambios[k] : o.visible[aud];
  }

  function alternar(o: OpcionMenu, aud: string) {
    const k = clave(superficie, o.clave, aud);
    const nuevo = !efectivo(o, aud);
    setCambios((previo) => {
      const siguiente = { ...previo };
      // Si vuelve a lo guardado, deja de ser un cambio.
      if (nuevo === o.visible[aud]) delete siguiente[k];
      else siguiente[k] = nuevo;
      return siguiente;
    });
  }

  const lote: CambioMenu[] = useMemo(
    () =>
      Object.entries(cambios).map(([k, visible]) => {
        const [s, c, a] = k.split("|");
        return { superficie: s as Superficie, clave: c, audiencia: a, visible };
      }),
    [cambios],
  );

  // Un encabezado por grupo aunque sus opciones lleguen intercaladas.
  const grupos = useMemo(() => {
    const byGroup = new Map<string, OpcionMenu[]>();
    for (const item of actual?.opciones ?? []) {
      const group = byGroup.get(item.grupo);
      if (group) group.push(item);
      else byGroup.set(item.grupo, [item]);
    }
    return Array.from(byGroup, ([nombre, opciones]) => ({ nombre, opciones }));
  }, [actual]);

  if (!esSuperAdmin) {
    return (
      <section className="page-stack">
        <div className="state-panel">Solo el super admin puede editar los menús.</div>
      </section>
    );
  }

  const columnas = `minmax(220px, 2fr) repeat(${actual?.audiencias.length ?? 1}, minmax(90px, 1fr))`;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Menús por rol</h2>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            className="button button-ghost button-sm"
            disabled={lote.length === 0 || guardar.isPending}
            onClick={() => setCambios({})}
          >
            Descartar
          </button>
          <button
            type="button"
            className="button button-primary button-sm"
            disabled={lote.length === 0 || guardar.isPending}
            onClick={() => guardar.mutate(lote)}
          >
            {guardar.isPending ? "Guardando…" : `Guardar${lote.length ? ` (${lote.length})` : ""}`}
          </button>
        </div>
      </div>

      <article className="panel">
        <p className="muted-small" style={{ margin: 0 }}>
          Aquí decides <strong>qué se muestra</strong> a cada rol, no qué se permite. Una pantalla
          sigue protegida por el backend aunque se oculte su enlace. Por eso solo puedes marcar una
          opción para los roles que el sistema ya deja usarla: mostrar un enlace que termina en un
          error no ayuda a nadie. Lo que aparece con «—» no está disponible para ese rol.
        </p>
      </article>

      <div className="tab-list">
        {SUPERFICIES.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={superficie === s.id}
            className={`tab ${superficie === s.id ? "tab-active" : ""}`}
            onClick={() => setSuperficie(s.id)}
          >
            {s.titulo}
          </button>
        ))}
      </div>
      <p className="muted-small" style={{ margin: 0 }}>
        {SUPERFICIES.find((s) => s.id === superficie)?.ayuda}
      </p>

      {isLoading && <div className="state-panel">Cargando…</div>}
      {error && <p className="form-error" role="alert">No se pudo cargar la configuración: {error.message}</p>}

      {actual && (
        <article className="panel">
          <div className="table-like">
            <div className="table-row table-head ![grid-template-columns:var(--columnas)] max-[1100px]:!hidden" style={{ "--columnas": columnas } as CSSProperties}>
              <span>Opción</span>
              {actual.audiencias.map((a) => (
                <span key={a} style={{ textAlign: "center" }}>{AUDIENCIA[a] ?? a}</span>
              ))}
            </div>

            {grupos.map((g) => (
              <div key={g.nombre}>
                <div
                  className="table-row"
                  style={{ gridTemplateColumns: "minmax(0, 1fr)", background: "var(--row)", fontWeight: 600 }}
                >
                  <span className="muted-small">{g.nombre}</span>
                </div>
                {g.opciones.map((o) => {
                  const apagada = o.capsula !== null && !o.capsula_encendida;
                  return (
                    <div
                      className={`table-row items-center ![grid-template-columns:var(--columnas)] max-[1100px]:![grid-template-columns:minmax(0,1fr)] ${apagada ? "text-[color:var(--muted)]" : ""}`}
                      key={o.clave}
                      style={{ "--columnas": columnas } as CSSProperties}
                    >
                      <span>
                        {formatDashboardModuleLabel(o.clave, o.etiqueta)}{" "}
                        <code className="muted-small">{o.clave}</code>
                        {apagada && (
                          <span
                            className="badge badge-pending"
                            style={{ marginLeft: 8 }}
                            title={`La cápsula «${o.capsula}» está apagada: no se muestra a nadie.`}
                          >
                            cápsula apagada
                          </span>
                        )}
                      </span>
                      {actual.audiencias.map((a) => {
                        if (!o.permitidas.includes(a)) {
                          return (
                            <span key={a} className="muted-small text-center max-[1100px]:hidden">—</span>
                          );
                        }
                        const fija = o.obligatoria_para.includes(a);
                        return (
                          <label key={a} className="flex min-h-[32px] items-center justify-center gap-2.5 max-[1100px]:justify-start">
                            <input
                              type="checkbox"
                              checked={efectivo(o, a)}
                              disabled={fija || guardar.isPending}
                              title={fija ? "No se puede ocultar: dejaría a alguien sin forma de entrar." : undefined}
                              aria-label={`${formatDashboardModuleLabel(o.clave, o.etiqueta)} para ${AUDIENCIA[a] ?? a}`}
                              onChange={() => alternar(o, a)}
                            />
                            <span className="hidden max-[1100px]:inline">{AUDIENCIA[a] ?? a}</span>
                          </label>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </article>
      )}
    </section>
  );
}
