"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createWorkRequest, getAllClientSites, getClients, getServices, getServiceRequests, type Prioridad } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { Modal } from "@/components/ui/modal";
import { PRIORIDAD } from "./etiquetas";
import s from "./ordenes.module.css";

/** Pedir un trabajo. Si lo pide el cliente, su empresa la pone el servidor. */
export function FormSolicitud({ comoCliente, readCatalog = false, onClose }: { comoCliente: boolean; readCatalog?: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [cliente, setCliente] = useState("");
  const [sede, setSede] = useState("");
  const [titulo, setTitulo] = useState("");
  const [detalle, setDetalle] = useState("");
  const [prioridad, setPrioridad] = useState<Prioridad>("medium");

  const [service, setService] = useState("");
  const [source, setSource] = useState("");
  const catalog = readCatalog && !comoCliente;
  const services = useQuery({ queryKey: QK.services(), queryFn: getServices, enabled: catalog });
  const inquiries = useQuery({
    queryKey: QK.serviceRequests(), queryFn: getServiceRequests, enabled: catalog && !!service && !!cliente,
  });
  const matches = (inquiries.data ?? []).filter(row => row.client_id === Number(cliente) &&
    row.service_id === Number(service) && row.status.toUpperCase() !== "CLOSED" && !row.project_id);
  const clientes = useQuery({ queryKey: QK.clients(), queryFn: getClients, enabled: !comoCliente });
  const sedes = useQuery({ queryKey: QK.allClientSites(), queryFn: getAllClientSites });
  const opciones = (sedes.data ?? []).filter((x) => comoCliente || String(x.client_id) === cliente);

  const crear = useMutation({
    mutationFn: () => createWorkRequest({
      ...(comoCliente ? {} : { client_id: Number(cliente) }),
      ...(catalog && service ? { service_id: Number(service), service_request_id: source ? Number(source) : null } : {}),
      site_id: sede ? Number(sede) : null, title: titulo.trim(), description: detalle.trim() || null, priority: prioridad,
    }),
    onSuccess: () => {
      notifySuccess("Solicitud registrada");
      void qc.invalidateQueries({ queryKey: QK.workRequests() });
      onClose();
    },
    onError: (e: unknown) => notifyError("No se pudo registrar la solicitud", e instanceof Error ? e.message : undefined),
  });

  return (
    <Modal isOpen title="Nueva solicitud" onClose={onClose}>
      <form className="entity-form" onSubmit={(e) => { e.preventDefault(); if (!crear.isPending) crear.mutate(); }}>
        {comoCliente ? null : (
          <label className={s.campo}>
            <span className="muted-small">Cliente</span>
            <select value={cliente} onChange={(e) => { setCliente(e.target.value); setSede(""); setSource(""); }} required>
              <option value="">{clientes.error ? "No se pudieron cargar los clientes" : "Elige un cliente"}</option>
              {(clientes.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
            </select>
          </label>
        )}
        {catalog && (
          <fieldset className="grid min-w-0 gap-3 rounded-xl border border-[var(--line)] p-3">
            <legend className="px-2 text-sm font-semibold">Catálogo comercial</legend>
            <label className={s.campo}>
              <span className="muted-small">Oferta (opcional)</span>
              <select value={service} onChange={e => { setService(e.target.value); setSource(""); }}>
                <option value="">Trabajo a medida</option>
                {services.data?.filter(row => row.active).map(row =>
                  <option key={row.id} value={row.id}>{row.title}{row.is_public === false ? " · interna" : ""}</option>)}
              </select>
            </label>
            {services.isError && <p role="alert">No se pudo leer el catálogo. Puedes registrar un trabajo a medida.</p>}
            {service && <p className="muted-small">El borrador incluirá las cantidades y vigencias de la oferta. Revisa los nombres que verá el cliente y define los precios antes de enviarla.</p>}
            {service && cliente && inquiries.isError && <p role="alert">No se pudieron consultar las solicitudes de servicio.</p>}
            {service && cliente && matches.length > 0 && (
              <label className={s.campo}>
                <span className="muted-small">Solicitud de servicio de este cliente (opcional)</span>
                <select value={source} onChange={e => setSource(e.target.value)}>
                  <option value="">Sin solicitud previa</option>
                  {matches.map(row => <option key={row.id} value={row.id}>#{row.id} · {row.request_type || "Consulta"} · {row.created_at?.slice(0, 10)}</option>)}
                </select>
              </label>
            )}
          </fieldset>
        )}
        <label className={s.campo}>
          <span className="muted-small">Sede (opcional)</span>
          <select value={sede} onChange={(e) => setSede(e.target.value)}>
            <option value="">{sedes.error ? "No se pudieron cargar las sedes" : "Sin sede"}</option>
            {opciones.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className={s.campo}>
          <span className="muted-small">Qué se necesita</span>
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} minLength={3} maxLength={200} required />
        </label>
        <label className={s.campo}>
          <span className="muted-small">Detalle (opcional)</span>
          <textarea value={detalle} onChange={(e) => setDetalle(e.target.value)} rows={4} maxLength={4000} />
        </label>
        <label className={s.campo}>
          <span className="muted-small">Prioridad</span>
          <select value={prioridad} onChange={(e) => setPrioridad(e.target.value as Prioridad)}>
            {Object.entries(PRIORIDAD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button className="button button-primary" type="submit" disabled={crear.isPending || titulo.trim().length < 3}>
          {crear.isPending ? "Registrando…" : "Registrar solicitud"}
        </button>
      </form>
    </Modal>
  );
}
