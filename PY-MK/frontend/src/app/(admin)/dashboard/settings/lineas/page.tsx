"use client";

import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  type AccesoLinea,
  cargarCatalogoLineas,
  createLinea,
  type FamiliaLinea,
  getAccesosLineas,
  getAlcanceUsuario,
  getLineas,
  type LineaNegocio,
  type MotivoAlcance,
  setAccesoLineas,
  updateLinea,
} from "@/lib/api";
import { confirmAction, notifyError, notifySuccess } from "@/lib/alerts";
import { getStoredUser } from "@/lib/auth";
import { QK } from "@/lib/query-keys";
import { ClasificarPorLinea } from "@/components/lineas/clasificar";
import { ModulosPorPersona } from "@/components/lineas/modulos";

const FAMILIA = { sec: "Ninja Sec", dev: "Ninja Dev" } as const;
const ROL: Record<string, string> = { super_admin: "Super admin", admin: "Admin", collaborator: "Carnalito" };
const MOTIVO: Record<MotivoAlcance, string> = {
  proyecto: "proyecto", orden: "orden de trabajo", ticket: "ticket", revision: "revisión", auditoria: "auditoría", linea: "su línea",
};
const mensaje = (e: unknown) => (e instanceof Error ? e.message : undefined);
const iguales = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

export default function LineasPage() {
  const esSuperAdmin = getStoredUser()?.role === "super_admin";
  const qc = useQueryClient();
  const lineas = useQuery({ queryKey: QK.businessLines(), queryFn: getLineas, enabled: esSuperAdmin });
  const accesos = useQuery({ queryKey: QK.businessLinesAccess(), queryFn: getAccesosLineas, enabled: esSuperAdmin });

  const cambiar = useMutation({
    mutationFn: (l: LineaNegocio) => updateLinea(l.id, { is_active: !l.is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.businessLines() }),
    onError: (e) => notifyError("No se pudo cambiar la línea", mensaje(e)),
  });
  const catalogo = useMutation({
    mutationFn: cargarCatalogoLineas,
    onSuccess: (d) => {
      qc.setQueryData(QK.businessLines(), d);
      notifySuccess("Catálogo cargado");
    },
    onError: (e) => notifyError("No se pudo cargar el catálogo", mensaje(e)),
  });

  async function alternar(l: LineaNegocio) {
    const usan = (accesos.data ?? []).filter((a) => a.line_ids.includes(l.id)).length;
    if (l.is_active && usan > 0) {
      const ok = await confirmAction({
        title: `Apagar ${l.name}`,
        text: `${usan} ${usan === 1 ? "persona la tiene" : "personas la tienen"}. La asignación se conserva por si la vuelves a encender.`,
        confirmText: "Apagar",
      });
      if (!ok) return;
    }
    cambiar.mutate(l);
  }

  if (!esSuperAdmin) {
    return (
      <section className="page-stack">
        <div className="state-panel">Solo el super admin puede gestionar las líneas.</div>
      </section>
    );
  }

  const activas = (lineas.data ?? []).filter((l) => l.is_active);
  const error = lineas.error ?? accesos.error;

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Líneas y accesos</h2>
        </div>
      </div>

      <article className="panel">
        <p className="muted-small" style={{ margin: 0 }}>
          El rol dice qué puede hacer una persona; la línea, sobre qué parte del negocio.{" "}
          <strong>Un admin ve solo lo de sus líneas.</strong> Lo que no tiene línea lo ven el super admin y quien
          tiene todas. Un carnalito ve solo los clientes con los que tiene trabajo asignado.
        </p>
      </article>

      {error ? <p className="form-error" role="alert">No se pudo cargar: {mensaje(error)}</p> : null}
      {lineas.isLoading || accesos.isLoading ? <div className="state-panel">Cargando…</div> : null}

      {accesos.data && lineas.data ? (
        <article className="panel">
          <div className="panel-head">
            <div><p className="eyebrow">Accesos</p><h3>Quién trabaja en qué línea</h3></div>
          </div>
          {activas.length === 0 ? <div className="empty-state">Enciende al menos una línea para asignarla.</div> : null}
          <div className="grid gap-3">
            {activas.length > 0
              ? accesos.data.map((a) => (
                  <FilaAcceso key={`${a.user_id}:${a.line_ids.join(",")}`} acceso={a} lineas={activas} />
                ))
              : null}
          </div>
        </article>
      ) : null}

      {lineas.data ? (
        <article className="panel">
          <div className="panel-head">
            <div><p className="eyebrow">Catálogo</p><h3>Líneas de negocio</h3></div>
            <button className="button button-ghost button-sm" type="button" disabled={catalogo.isPending} onClick={() => catalogo.mutate()}>
              {catalogo.isPending ? "Cargando…" : "Añadir las que faltan del catálogo"}
            </button>
          </div>
          {lineas.data.length === 0 ? <div className="empty-state">Todavía no hay líneas.</div> : null}
          <ul className="m-0 grid list-none gap-2 p-0">
            {lineas.data.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--border)] py-2">
                <div className="min-w-0">
                  <strong>{l.name}</strong> <code className="muted-small">{l.code}</code>
                  <div className="muted-small">
                    {l.family ? FAMILIA[l.family] : "Ambas"}
                    {l.description ? `. ${l.description}` : ""}
                  </div>
                </div>
                <label className="flex min-h-[32px] items-center gap-2">
                  <input
                    type="checkbox"
                    style={{ width: "auto" }}
                    checked={l.is_active}
                    disabled={cambiar.isPending}
                    aria-label={`${l.name} encendida`}
                    onChange={() => alternar(l)}
                  />
                  <span className="muted-small">{l.is_active ? "Encendida" : "Apagada"}</span>
                </label>
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      <ModulosPorPersona />

      {lineas.data ? <ClasificarPorLinea lineas={lineas.data} /> : null}

      <NuevaLinea />
    </section>
  );
}

function FilaAcceso({ acceso, lineas }: { acceso: AccesoLinea; lineas: LineaNegocio[] }) {
  const qc = useQueryClient();
  // Conserva también las asignadas que están apagadas: guardar no las quita.
  const [marcadas, setMarcadas] = useState<number[]>(acceso.line_ids);
  const guardar = useMutation({
    mutationFn: () => setAccesoLineas(acceso.user_id, marcadas),
    onSuccess: (nuevo) => {
      void qc.invalidateQueries({ queryKey: QK.moduleAccess() });
      qc.setQueryData<AccesoLinea[]>(QK.businessLinesAccess(), (lista) =>
        lista?.map((x) => (x.user_id === nuevo.user_id ? nuevo : x)),
      );
      notifySuccess("Líneas guardadas", acceso.full_name);
    },
    onError: (e) => notifyError("No se pudo guardar", mensaje(e)),
  });
  const cambio = !iguales(marcadas, acceso.line_ids);
  const todas = lineas.every((l) => marcadas.includes(l.id));

  function alternar(id: number) {
    setMarcadas((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  }
  function alternarTodas() {
    const ids = lineas.map((l) => l.id);
    setMarcadas((m) => (todas ? m.filter((x) => !ids.includes(x)) : [...new Set([...m, ...ids])]));
  }

  return (
    <fieldset className="m-0 min-w-0 border-0 border-b border-solid border-[color:var(--border)] p-0 pb-3" disabled={guardar.isPending}>
      <legend className="p-0">
        <strong>{acceso.full_name}</strong>{" "}
        <span className="muted-small">
          {ROL[acceso.role_code] ?? acceso.role_code}
          {acceso.is_active ? "" : ", desactivado"}
        </span>
      </legend>
      <div className="muted-small [overflow-wrap:anywhere]">{acceso.email}</div>
      {acceso.all_lines ? (
        <p className="muted-small" style={{ margin: "6px 0 0" }}>Tiene todas las líneas, siempre.</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {lineas.map((l) => (
              <label key={l.id} className="flex min-h-[32px] items-center gap-2">
                <input
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={marcadas.includes(l.id)}
                  aria-label={`${l.name} para ${acceso.full_name}`}
                  onChange={() => alternar(l.id)}
                />
                <span>{l.name}</span>
              </label>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="button button-ghost button-sm" type="button" onClick={alternarTodas}>
              {todas ? "Quitar todas" : "Marcar todas"}
            </button>
            <button className="button button-primary button-sm" type="button" disabled={!cambio} onClick={() => guardar.mutate()}>
              {guardar.isPending ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </>
      )}
      <Alcance acceso={acceso} />
    </fieldset>
  );
}

function Alcance({ acceso }: { acceso: AccesoLinea }) {
  const [abierto, setAbierto] = useState(false);
  const q = useQuery({
    queryKey: QK.businessLinesScope(acceso.user_id),
    queryFn: () => getAlcanceUsuario(acceso.user_id),
    enabled: abierto,
    retry: false,
  });
  return (
    <details className="mt-2" onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary className="min-h-[32px] cursor-pointer py-1">
        Qué clientes ve<span className="sr-only"> {acceso.full_name}</span>
      </summary>
      {q.isLoading ? <p className="muted-small" role="status">Cargando…</p> : null}
      {q.error ? <p className="form-error" role="alert">No se pudo cargar: {mensaje(q.error)}</p> : null}
      {q.data?.all_clients ? <p className="muted-small" style={{ margin: 0 }}>Todos los clientes.</p> : null}
      {q.data && !q.data.all_clients && q.data.clients.length === 0 ? (
        <p className="muted-small" style={{ margin: 0 }}>Ninguno. A un admin, asígnale una línea; a un carnalito, un proyecto, una orden o un ticket.</p>
      ) : null}
      {q.data && q.data.clients.length > 0 ? (
        <ul className="m-0 grid gap-1 pl-5">
          {q.data.clients.map((c) => (
            <li key={c.id} className="[overflow-wrap:anywhere]">
              {c.company_name} <span className="muted-small">por {c.reasons.map((r) => MOTIVO[r]).join(", ")}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}

function NuevaLinea() {
  const qc = useQueryClient();
  const [nombre, setNombre] = useState("");
  const [codigo, setCodigo] = useState("");
  const [familia, setFamilia] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const crear = useMutation({
    mutationFn: () =>
      createLinea({
        code: codigo,
        name: nombre.trim(),
        description: descripcion.trim() || null,
        family: (familia || null) as FamiliaLinea,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.businessLines() });
      setNombre("");
      setCodigo("");
      setFamilia("");
      setDescripcion("");
      notifySuccess("Línea creada");
    },
    onError: (e) => notifyError("No se pudo crear", mensaje(e)),
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    crear.mutate();
  }

  return (
    <article className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Catálogo</p><h3>Nueva línea</h3></div>
      </div>
      <form className="entity-form" onSubmit={enviar}>
        <label>
          Nombre
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} required minLength={2} maxLength={80} placeholder="Ninja Forense" />
        </label>
        <label>
          Código, no se puede cambiar después
          <input
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.toLowerCase())}
            required
            maxLength={30}
            pattern="[a-z][a-z0-9\-]{1,29}"
            title="Minúsculas, números y guiones; empieza por letra"
            placeholder="forense"
          />
        </label>
        <label>
          Grupo
          <select value={familia} onChange={(e) => setFamilia(e.target.value)}>
            <option value="">Ambas</option>
            <option value="sec">Ninja Sec</option>
            <option value="dev">Ninja Dev</option>
          </select>
        </label>
        <label>
          Descripción
          <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={255} />
        </label>
        <button className="button button-primary" type="submit" disabled={crear.isPending}>
          {crear.isPending ? "Creando…" : "Crear línea"}
        </button>
      </form>
    </article>
  );
}
