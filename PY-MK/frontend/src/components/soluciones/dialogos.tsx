"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createProspect, createSolution, getClients, getLeads, getProjects, setSolutionItems, updateSolution, type Solucion,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { useCommercialAccess } from "@/components/commercial/access";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { QK } from "@/lib/query-keys";

const SUGERIDAS = [
  "Portafolios para arquitectos", "Portafolios profesionales", "Automatización de procesos", "Sistemas a medida", "Tiendas en línea",
];

function useGuardar(fn: () => Promise<Solucion>, aviso: string, alTerminar: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      notifySuccess(aviso);
      qc.invalidateQueries({ queryKey: QK.solutions() });
      qc.invalidateQueries({ queryKey: QK.leads() });
      alTerminar();
    },
    onError: (e) => notifyError("No se pudo guardar", e instanceof Error ? e.message : undefined),
  });
}

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return <label className="form-field"><span className="form-label">{etiqueta}</span>{children}</label>;
}

export function DialogoSolucion({ solucion, onClose }: { solucion?: Solucion; onClose: () => void }) {
  const [name, setName] = useState(solucion?.name ?? "");
  const [description, setDescription] = useState(solucion?.description ?? "");
  const [activa, setActiva] = useState(solucion?.is_active ?? true);
  const m = useGuardar(
    () => {
      const d = { name, description: description.trim() || null, is_active: activa };
      return solucion ? updateSolution(solucion.id, d) : createSolution(d);
    },
    "Solución guardada", onClose,
  );
  return (
    <Modal isOpen size="simple" title={solucion ? "Editar solución" : "Nueva solución"} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!m.isPending) m.mutate(); }}>
        <Campo etiqueta="Nombre *">
          <input className="suggestions" list="soluciones-sugeridas" value={name} minLength={3} maxLength={120} required onChange={(e) => setName(e.target.value)} />
        </Campo>
        <datalist id="soluciones-sugeridas">{SUGERIDAS.map((s) => <option key={s} value={s} />)}</datalist>
        <Campo etiqueta="Qué resuelve (opcional)">
          <textarea rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Campo>
        {solucion ? (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Se sigue ofreciendo
          </label>
        ) : null}
        <div className="form-actions">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={m.isPending}>Guardar solución</Button>
        </div>
      </form>
    </Modal>
  );
}

export function DialogoPosible({ solucion, onClose }: { solucion: Solucion; onClose: () => void }) {
  const [f, setF] = useState({ contact_name: "", company_name: "", email: "", phone: "", message: "" });
  const poner = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const m = useGuardar(
    () => createProspect(solucion.id, {
      contact_name: f.contact_name, company_name: f.company_name || undefined, email: f.email || undefined,
      phone: f.phone || undefined, message: f.message || undefined,
    }),
    "Posible cliente registrado", onClose,
  );
  const sinContacto = !f.email.trim() && !f.phone.trim();
  return (
    <Modal isOpen title={`Posible cliente: ${solucion.name}`} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!m.isPending) m.mutate(); }}>
        <Campo etiqueta="Nombre de la persona *"><input value={f.contact_name} minLength={2} maxLength={150} required onChange={poner("contact_name")} /></Campo>
        <Campo etiqueta="Empresa (opcional)"><input value={f.company_name} maxLength={150} onChange={poner("company_name")} /></Campo>
        <Campo etiqueta="Correo"><input type="email" value={f.email} aria-describedby={sinContacto ? "posible-contacto" : undefined} onChange={poner("email")} /></Campo>
        <Campo etiqueta="Teléfono"><input type="tel" value={f.phone} maxLength={50} aria-describedby={sinContacto ? "posible-contacto" : undefined} onChange={poner("phone")} /></Campo>
        {sinContacto ? <p id="posible-contacto" className="muted-small">Escribe un correo o un teléfono.</p> : null}
        <Campo etiqueta="Qué necesita (opcional)"><textarea rows={3} maxLength={1000} value={f.message} onChange={poner("message")} /></Campo>
        <div className="form-actions">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={m.isPending} disabled={sinContacto}>Registrar posible cliente</Button>
        </div>
      </form>
    </Modal>
  );
}

function Casillas({ titulo, filas, marcadas, alternar }: {
  titulo: string; filas: { id: number; texto: string }[]; marcadas: Set<number>; alternar: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const visible = filas.filter(({ texto }) => texto.toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es")));
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend>{titulo}</legend>
      {filas.length > 8 && (
        <label className="form-field">{"Buscar en " + titulo.toLocaleLowerCase("es")}
          <input type="search" placeholder="Nombre" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      )}
      <div className="grid max-h-56 gap-1 overflow-y-auto">
        {visible.length ? visible.map((f) => (
          <label key={f.id} className="flex min-w-0 items-start gap-2 break-words">
            <input type="checkbox" checked={marcadas.has(f.id)} onChange={() => alternar(f.id)} />
            <span className="min-w-0">{f.texto}</span>
          </label>
        )) : <p className="muted-small">{filas.length ? "Sin coincidencias" : "No hay ninguno todavía."}</p>}
      </div>
    </fieldset>
  );
}

const cambiar = (s: Set<number>, id: number) => {
  const n = new Set(s);
  if (!n.delete(id)) n.add(id);
  return n;
};

export function DialogoElegir({ solucion, onClose }: { solucion: Solucion; onClose: () => void }) {
  const proyectos = useQuery({ queryKey: QK.projects(), queryFn: getProjects });
  const leads = useQuery({ queryKey: QK.leads(), queryFn: getLeads });
  const { canRead } = useCommercialAccess();
  const showClients = canRead("clients");
  const clientes = useQuery({ queryKey: QK.clients(), queryFn: getClients, enabled: showClients });
  const [ps, setPs] = useState(() => new Set(solucion.projects.map((p) => p.id)));
  const [ls, setLs] = useState(() => new Set(solucion.prospects.map((p) => p.id)));
  const m = useGuardar(
    () => setSolutionItems(solucion.id, { project_ids: [...ps], lead_ids: [...ls] }), "Relación guardada", onClose,
  );
  const empresa = new Map((showClients && clientes.isSuccess ? clientes.data : []).map((c) => [c.id, c.company_name]));
  return (
    <Modal isOpen title={`Qué pertenece a ${solucion.name}`} onClose={onClose}>
      {proyectos.isSuccess && leads.isSuccess ? (
        <form className="grid gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!m.isPending) m.mutate(); }}>
          <Casillas titulo="Proyectos" marcadas={ps} alternar={(id) => setPs((s) => cambiar(s, id))}
            filas={proyectos.data.map((p) => ({ id: p.id, texto: showClients ? `${p.name} (${p.client_id ? empresa.get(p.client_id) ?? "cliente" : "sin cliente"})` : p.name }))} />
          <Casillas titulo="Posibles clientes" marcadas={ls} alternar={(id) => setLs((s) => cambiar(s, id))}
            filas={leads.data.map((l) => ({ id: l.id, texto: l.company_name ? `${l.company_name} (${l.contact_name})` : l.contact_name }))} />
          <div className="form-actions">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={m.isPending}>Guardar relación</Button>
        </div>
        </form>
      ) : proyectos.isError || leads.isError ? <p role="alert">No se pudieron cargar las listas. Cierra y vuelve a intentarlo.</p>
        : <p className="muted-small">Cargando…</p>}
    </Modal>
  );
}
