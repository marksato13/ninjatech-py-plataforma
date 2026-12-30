"use client";

import { Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";

import {
  createSupportTicket,
  getClientSystems,
  getSupportTicket,
  getSupportTickets,
  SupportTicketDetail,
  SupportTicketItem,
  TicketKind,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getStatusBadgeClass } from "@/lib/role-utils";
import { getSeverityLabel, getTicketStatusLabel } from "@/lib/labels";
import { Modal } from "@/components/ui/modal";
import { QK } from "@/lib/query-keys";
import { fechaHora, PRIORIDADES } from "@/components/portal/etiquetas";
import { AvisoGarantia, BadgeFase, BadgeTipo, CambioCliente } from "@/components/tickets/solicitud-cambio";
import { ConversacionTicket } from "@/components/portal/conversacion-ticket";
import { Ticket } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, LoadingState } from "@/components/ui/query-state";
import { esRechazoDeSesion, SessionExpiredError } from "@/lib/session-expired";
import { coincide, FiltroLista, SinResultados, useFiltroUrl, type OpcionEstado } from "@/components/portal/filtro-lista";
import styles from "./tickets.module.css";

const CERRADOS = ["resolved", "closed"];
// D-28: el mismo modelo de filtro que Proyectos y Trabajos. Por defecto, los abiertos, como antes.
const ESTADOS: OpcionEstado[] = [
  { valor: "abiertos", texto: "Abiertos" }, { valor: "cerrados", texto: "Cerrados" }, { valor: "todos", texto: "Todos" },
];

export default function PortalTicketsPage() {
  return <Suspense fallback={<LoadingState>Cargando tickets…</LoadingState>}><TicketsDelPortal /></Suspense>;
}

function TicketsDelPortal() {
  const filtro = useFiltroUrl("abiertos");
  const [detail, setDetail] = useState<SupportTicketDetail | null>(null);
  // D-45: un aviso abre su ticket con ?ticket=N. Al cerrarlo no se vuelve a abrir solo.
  const pedido = Number(useSearchParams().get("ticket")) || 0;
  const [descartado, setDescartado] = useState(0);
  const desdeAviso = useQuery({
    queryKey: QK.ticket(pedido), queryFn: () => getSupportTicket(pedido), enabled: pedido > 0 && descartado !== pedido,
  });
  const abierto = detail ?? (pedido > 0 && descartado !== pedido ? desdeAviso.data ?? null : null);
  const [createOpen, setCreateOpen] = useState(false);
  const [formKind, setFormKind] = useState<TicketKind>("incidencia");
  const [formSystem, setFormSystem] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formPriority, setFormPriority] = useState("medium");
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  // La API filtra por UN estado; antes "Abiertos" pedía solo `open` y un ticket en
  // curso o pendiente (p. ej. un cambio ya convertido en tarea) no salía en ninguna pestaña.
  const { data: todos = [], isLoading, isFetching, error, refetch } = useQuery<SupportTicketItem[]>({
    queryKey: QK.tickets({ portal: true }),
    queryFn: () => getSupportTickets(),
  });
  const tickets = todos.filter((t) => (filtro.estado === "todos" || (filtro.estado === "cerrados") === CERRADOS.includes(t.status))
    && coincide([`#${t.id}`, t.title, getTicketStatusLabel(t.status)], filtro.q));

  // 35-P-03: el cliente solo ve SUS sistemas (el backend filtra por su perfil).
  const sistemasQuery = useQuery({ queryKey: QK.clientSystems(), queryFn: () => getClientSystems() });
  const { data: misSistemas, error: errorSistemas, isLoading: cargandoSistemas } = sistemasQuery;
  // Un rechazo no se arregla reintentando; un corte, sí.
  const sistemasDenegados = errorSistemas instanceof SessionExpiredError || esRechazoDeSesion(errorSistemas);
  const sistemas = (misSistemas?.systems ?? []).filter((s) => s.status !== "retirado");
  const nombreSistema = (id?: number | null) => (id ? misSistemas?.systems.find((s) => s.id === id)?.name ?? null : null);

  // El ticket a medio escribir se conserva al cerrar, al cambiar de tipo y al reintentar:
  // solo enviarlo lo vacía.
  function abrirCrear(kind: TicketKind) {
    setFormKind(kind);
    setCreateOpen(true);
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!formTitle.trim()) return;
    if (formKind === "cambio" && !formSystem) return;
    setSaving(true);
    try {
      await createSupportTicket({
        client_id: 0,  // overridden by backend from client profile
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        priority: formPriority,
        kind: formKind,
        system_id: formSystem ? Number(formSystem) : null,
      });
      notifySuccess(formKind === "cambio" ? "Solicitud de cambio enviada" : "Ticket creado", formKind === "cambio" ? "El equipo la estimará y verás aquí las horas para aprobarlas." : undefined);
      queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
      setCreateOpen(false);
      setFormTitle("");
      setFormDescription("");
      setFormPriority("medium");
      setFormSystem("");
      filtro.cambiar({ estado: "abiertos" });
    } catch (err) {
      notifyError("No se pudo crear el ticket", err instanceof Error ? err.message : "");
    } finally {
      setSaving(false);
    }
  }

  const esCambio = formKind === "cambio";

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Tickets</h2>
        </div>
        <div className={`panel-actions ${styles.acciones}`}>
          <button className="button button-secondary" type="button" onClick={() => abrirCrear("cambio")}>
            Pedir un cambio
          </button>
          <button className="button button-primary" type="button" onClick={() => abrirCrear("incidencia")}>
            Nuevo ticket
          </button>
        </div>
      </div>
      <FiltroLista filtro={filtro} opciones={ESTADOS} buscarEn="Buscar tickets por número, título o estado"
        total={error || isLoading ? null : tickets.length} nombre={["ticket", "tickets"]} />
      <article className="panel">
        {error ? (
          <ErrorState onRetry={error instanceof SessionExpiredError || esRechazoDeSesion(error) ? undefined : () => void refetch()} retrying={isFetching}>No se pudieron cargar los tickets: {error.message}</ErrorState>
        ) : isLoading ? (
          <LoadingState>Cargando tickets…</LoadingState>
        ) : todos.length === 0 ? (
          <EmptyState icon={Ticket} title="Todavía no tienes tickets." description="Si algo falla o necesitas un cambio, ábrelo desde aquí." />
        ) : tickets.length === 0 ? (
          filtro.q.trim() ? <SinResultados onLimpiar={filtro.limpiar} />
            : <EmptyState icon={Ticket} title={`No hay tickets ${filtro.estado === "cerrados" ? "cerrados" : "abiertos"}.`}
              action={filtro.hay ? { label: "Quitar filtros", onClick: filtro.limpiar } : undefined} />
        ) : (
          <div className="table-like">
            <div className="table-row table-head !grid-cols-[64px_minmax(0,1fr)_110px_140px] max-[700px]:!grid-cols-[minmax(0,1fr)] max-[700px]:!hidden">
              <span>ID</span>
              <span>Título</span>
              <span>Prioridad</span>
              <span>Estado</span>
            </div>
            {tickets.map((ticket) => (
              <div className="table-row !grid-cols-[64px_minmax(0,1fr)_110px_140px] max-[700px]:!grid-cols-[minmax(0,1fr)]" key={ticket.id}>
                <span>#{ticket.id}</span>
                <span className={styles.titulo}>
                  <button
                    className={`button button-ghost ${styles.abrir}`}
                    type="button"
                    onClick={async () => {
                      try {
                        setDetail(await getSupportTicket(ticket.id));
                      } catch (err) {
                        notifyError("No se pudo abrir el ticket", err instanceof Error ? err.message : "");
                      }
                    }}
                  >
                    {ticket.title}
                  </button>
                  <span className={styles.etiquetas}>
                    <BadgeTipo kind={ticket.kind} />
                    {nombreSistema(ticket.system_id) ? <span className="badge badge-draft">{nombreSistema(ticket.system_id)}</span> : null}
                    {ticket.kind === "cambio" ? <BadgeFase ticket={ticket} /> : <AvisoGarantia ticket={ticket} />}
                  </span>
                </span>
                <span>{getSeverityLabel(ticket.priority)}</span>
                <span>
                  <span className={`badge ${getStatusBadgeClass(ticket.status)}`}>
                    {getTicketStatusLabel(ticket.status)}
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}
      </article>

      <Modal isOpen={createOpen} title={esCambio ? "Pedir un cambio" : "Nuevo ticket"} onClose={() => { if (!saving) setCreateOpen(false); }}>
        <form className="entity-form" onSubmit={handleCreate}>
          <select aria-label="Tipo" value={formKind} onChange={(e) => setFormKind(e.target.value as TicketKind)}>
            <option value="incidencia">Algo falla (incidencia)</option>
            <option value="cambio">Quiero algo nuevo en un sistema (cambio)</option>
          </select>
          {esCambio && errorSistemas ? (
            <ErrorState onRetry={sistemasDenegados ? undefined : () => void sistemasQuery.refetch()} retrying={sistemasQuery.isFetching}>
              No se pudieron cargar tus sistemas. Lo que escribiste se conserva: vuelve a intentarlo o abre un ticket normal.
            </ErrorState>
          ) : esCambio && cargandoSistemas ? (
            <LoadingState>Cargando tus sistemas…</LoadingState>
          ) : esCambio && sistemas.length === 0 ? (
            <p className={`muted-small ${styles.nota}`}>
              Aún no tienes sistemas registrados con nosotros. Abre un ticket normal y lo vemos juntos.
            </p>
          ) : (
            <select
              aria-label="Sistema"
              value={formSystem}
              onChange={(e) => setFormSystem(e.target.value)}
              required={esCambio}
            >
              <option value="">{esCambio ? "¿Sobre qué sistema?" : "Sistema afectado (opcional)"}</option>
              {sistemas.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}
          <input
            aria-label={esCambio ? "Qué quieres que cambie" : "Título del ticket"}
            placeholder={esCambio ? "Qué quieres que cambie" : "Título del ticket"}
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            required
          />
          <textarea
            aria-label={esCambio ? "Detalle del cambio" : "Descripción del problema"}
            placeholder={esCambio ? "Cuéntanos el detalle: qué necesitas y para qué" : "Descripción del problema (opcional)"}
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            rows={4}
          />
          <select aria-label="Prioridad" value={formPriority} onChange={(e) => setFormPriority(e.target.value)}>
            {PRIORIDADES.map((p) => (
              <option key={p.value} value={p.value}>Prioridad {p.label.toLowerCase()}</option>
            ))}
          </select>
          {esCambio ? (
            <p className={`muted-small ${styles.nota}`}>
              El equipo estimará las horas. Nada se hace hasta que tú lo apruebes.
            </p>
          ) : null}
          <div className="panel-actions">
            <button className="button button-primary" type="submit" disabled={saving || (esCambio && !formSystem)}>
              {saving ? "Enviando..." : esCambio ? "Enviar solicitud" : "Crear ticket"}
            </button>
            <button className="button button-ghost" type="button" onClick={() => setCreateOpen(false)} disabled={saving}>
              Cancelar
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!abierto}
        title={abierto ? `${abierto.kind === "cambio" ? "Cambio" : "Ticket"} #${abierto.id}` : "Detalle del ticket"}
        onClose={() => { setDetail(null); setDescartado(pedido); }}
      >
        {abierto ? (
          <div className="page-stack">
            <div className={styles.etiquetasDetalle}>
              <BadgeTipo kind={abierto.kind} />
              {nombreSistema(abierto.system_id) ? <span className="badge badge-draft">{nombreSistema(abierto.system_id)}</span> : null}
              <AvisoGarantia ticket={abierto} />
            </div>
            {abierto.kind === "cambio" ? (
              <CambioCliente key={abierto.id} ticket={abierto} onActualizado={(t) => setDetail({ ...abierto, ...t })} />
            ) : null}
            <div className="card-meta">
              <div>
                <span className="card-label">Descripción</span>
                <span>{abierto.description || "-"}</span>
              </div>
              <div>
                <span className="card-label">Resolución</span>
                <span>{abierto.resolution || "-"}</span>
              </div>
              <div>
                <span className="card-label">Apertura</span>
                <span>{fechaHora(abierto.opened_at)}</span>
              </div>
            </div>
            <ConversacionTicket
              key={abierto.id}
              ticket={abierto}
              onActualizado={(t) => {
                setDetail(t);
                queryClient.invalidateQueries({ queryKey: QK.ticketsAll() });
              }}
            />
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
