"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, CheckCircle } from "lucide-react";

import { getClientNotices, markAllClientNoticesRead, markClientNoticesRead, type AvisoCliente, type AvisosCliente } from "@/lib/api";
import { notifyError } from "@/lib/alerts";
import { QK } from "@/lib/query-keys";
import { cifra, cuando, ordenar, TIPO_AVISO } from "./avisos-logica";

/**
 * D-45: centro de avisos del portal. Lo que cambió en las cosas del cliente en los
 * últimos 30 días. Abrir un aviso lo marca como leído; también se puede marcar uno
 * o todos sin abrirlos. No se envía ningún correo.
 */
export function AvisosCliente() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const avisos = useQuery({ queryKey: QK.clientNotices(), queryFn: getClientNotices, refetchInterval: 120_000 });
  const guardar = (v: AvisosCliente) => qc.setQueryData(QK.clientNotices(), v);
  const marcar = useMutation({
    mutationFn: (keys: string[] | null) => (keys ? markClientNoticesRead(keys) : markAllClientNoticesRead()),
    onSuccess: guardar,
    onError: (e: unknown) => notifyError("No se pudo marcar como leído", e instanceof Error ? e.message : undefined),
  });

  useEffect(() => {
    if (!open) return;
    function fuera(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [open]);

  const sinLeer = avisos.data?.unread ?? 0;
  const lista = ordenar(avisos.data?.items ?? []);

  function abrir(aviso: AvisoCliente) {
    setOpen(false);
    if (!aviso.read) marcar.mutate([aviso.key]);
  }

  return (
    <div className="notification-center" ref={rootRef}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          rootRef.current?.querySelector("button")?.focus();
        }
      }}>
      <button type="button" className="notification-bell" aria-expanded={open} aria-controls={panelId}
        aria-label={`Avisos${sinLeer > 0 ? `, ${sinLeer} sin leer` : ""}`} onClick={() => setOpen((v) => !v)}>
        <Bell size={20} aria-hidden="true" />
        {sinLeer > 0 && <span className="notification-bell__count">{cifra(sinLeer)}</span>}
      </button>

      {open && (
        <div className="notification-panel" id={panelId} role="region" aria-label="Avisos">
          <div className="notification-panel__head">
            <strong>Avisos</strong>
            {sinLeer > 0 && (
              <button type="button" className="button button-ghost button-sm" disabled={marcar.isPending}
                onClick={() => marcar.mutate(null)}>
                Marcar todo como leído
              </button>
            )}
          </div>
          <div className="notification-panel__body grid-cols-1">
            {avisos.isLoading ? <p role="status">Cargando avisos…</p>
              : avisos.isError ? (
                <div role="alert" className="grid gap-2">
                  <p className="form-error">No se pudieron cargar los avisos.</p>
                  <button type="button" className="button button-secondary button-sm" disabled={avisos.isFetching}
                    onClick={() => void avisos.refetch()}>Reintentar</button>
                </div>
              ) : lista.length === 0 ? (
                <div className="empty-state"><CheckCircle size={16} aria-hidden="true" /> No hay novedades en los últimos 30 días.</div>
              ) : (
                <ul className="grid min-w-0 gap-1" aria-label="Lista de avisos">
                  {lista.map((aviso) => (
                    <li key={aviso.key} className="flex min-w-0 items-start gap-1">
                      <Link href={aviso.href} className="list-row min-w-0 flex-1" onClick={() => abrir(aviso)}>
                        <span aria-hidden="true" className="mt-1.5 inline-block size-2 shrink-0 rounded-full"
                          style={{ background: aviso.read ? "transparent" : "var(--primary)" }} />
                        <span className="grid min-w-0 flex-1 gap-0.5 [overflow-wrap:anywhere]">
                          <span className="muted-small">
                            {TIPO_AVISO[aviso.kind]}, {cuando(aviso.at)}{aviso.read ? "" : <span className="sr-only">, sin leer</span>}
                          </span>
                          {aviso.read ? <span className="text-sm">{aviso.title}</span> : <strong className="text-sm">{aviso.title}</strong>}
                          {aviso.detail ? <span className="muted-small line-clamp-2">{aviso.detail}</span> : null}
                        </span>
                      </Link>
                      {!aviso.read && (
                        <button type="button" className="button button-ghost button-icon" disabled={marcar.isPending}
                          aria-label={`Marcar como leído: ${aviso.title}`} title="Marcar como leído"
                          onClick={() => marcar.mutate([aviso.key])}>
                          <Check size={15} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
