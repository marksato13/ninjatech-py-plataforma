"use client";

import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Download, Plus, SearchX } from "lucide-react";
import { useState } from "react";

import { fechaCorta } from "@/components/ninja-dev/etiquetas";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { notifyError } from "@/lib/alerts";
import { getMe } from "@/lib/api";
import { downloadAuditPlan, getAudits, type Audit } from "@/lib/api/audits";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";
import { AuditDialog } from "./audit-dialog";
import { AuditEditDialog } from "./audit-edit-dialog";
import { AuditProgram } from "./audit-program";
import { auditTypes, filterAudits, frameworks, initialFilters, statuses } from "./model";
import styles from "./audits.module.css";

const PAGE_SIZE = 12;
const badges = { planned: "badge-draft", in_progress: "badge-active", reporting: "badge-pending", closed: "badge-approved" };

function Schedule({ audit }: { audit: Audit }) {
  const { planned_start: start, planned_end: end } = audit;
  if (!start && !end) return <span className="muted-small">Sin fechas</span>;
  return <>
    {start && <time dateTime={start} className="block">{end ? "Del" : "Desde el"} {fechaCorta(start)}</time>}
    {end && <time dateTime={end} className="block">{start ? "al" : "Hasta el"} {fechaCorta(end)}</time>}
  </>;
}

function AuditTable({ audits, openId, onOpen, onEdit }: {
  audits: Audit[]; openId: number | null; onOpen: (id: number | null) => void; onEdit?: (audit: Audit) => void;
}) {
  const plan = useMutation({
    mutationFn: downloadAuditPlan,
    onError: () => void notifyError("No se pudo descargar el plan", "Actualiza la lista y vuelve a intentarlo."),
  });
  return (
    <div className="data-table">
      <table className={styles.table} aria-label="Encargos de auditoría">
        <thead><tr>
          <th scope="col">Encargo y cliente</th>
          <th scope="col">Marco y tipo</th>
          <th scope="col">Auditor líder</th>
          <th scope="col">Fechas previstas</th>
          <th scope="col">Estado</th>
          <th scope="col">Plan y programa</th>
        </tr></thead>
        <tbody>
          {audits.map(audit => (
            <tr key={audit.id}>
              <td>
                <div className="muted-small">{audit.code}</div>
                <strong>{audit.title}</strong>
                <div>{audit.client_name ?? `Cliente #${audit.client_id}`}</div>
              </td>
              <td data-label="Marco y tipo">
                <div>{frameworks[audit.framework]}<div className="muted-small">{auditTypes[audit.audit_type]}</div></div>
              </td>
              <td data-label="Auditor líder">{audit.lead_auditor_name ?? `Usuario #${audit.lead_auditor_id}`}</td>
              <td data-label="Fechas previstas"><div><Schedule audit={audit} /></div></td>
              <td data-label="Estado"><span className={`badge ${badges[audit.status]}`}>{statuses[audit.status]}</span></td>
              <td>
                <Button variant="secondary" className="button-sm" aria-label={`Descargar plan PDF de ${audit.code}`}
                  loading={plan.isPending && plan.variables.id === audit.id} disabled={plan.isPending}
                  onClick={() => plan.mutate(audit)}>
                  <Download aria-hidden="true" />Plan PDF
                </Button>
                <Button variant="link" className="button-sm" aria-expanded={openId === audit.id}
                  aria-label={`${openId === audit.id ? "Cerrar" : "Abrir"} el programa de trabajo de ${audit.code}`}
                  onClick={() => onOpen(openId === audit.id ? null : audit.id)}>
                  {openId === audit.id ? "Cerrar programa" : "Programa"}
                </Button>
                {onEdit && <Button variant="link" className="button-sm" aria-label={`Editar ${audit.code}`} onClick={() => onEdit(audit)}>Editar</Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuditList({ viewerId, canCreate, assignedOnly, isAdmin }: {
  viewerId: number; canCreate: boolean; assignedOnly: boolean; isAdmin: boolean;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QK.audits(viewerId), queryFn: getAudits });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Audit | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  // El servidor ya limita al colaborador a sus encargos y a los que tienen pruebas suyas (26-P2).
  const audits = query.data ?? [];
  const [openId, setOpenId] = useState<number | null>(null);
  const opened = audits.find(audit => audit.id === openId);
  const clients = new Map(audits.map(audit => [audit.client_id, audit.client_name ?? `Cliente #${audit.client_id}`]));
  const filtered = filterAudits(audits, filters);
  const current = Math.min(page, Math.ceil(filtered.length / PAGE_SIZE) || 1);

  function changeFilters(next: Partial<typeof initialFilters>) {
    setFilters(previous => ({ ...previous, ...next }));
    setPage(1);
  }
  function clear() {
    changeFilters(initialFilters);
  }

  return (
    <section className="page-stack">
      <div className="section-heading">
        <div>
          <h2>Encargos de auditoría</h2>
          {assignedOnly && <p className="muted-small">Aquí aparecen las auditorías a tu cargo y las que tienen pruebas asignadas a ti.</p>}
        </div>
        {canCreate && <Button onClick={() => setCreating(true)}><Plus aria-hidden="true" />Nuevo encargo</Button>}
      </div>
      {query.isPending ? <Skeleton label="Cargando encargos" /> : query.isError ? (
        <div className="state-panel panel-actions items-center" role="alert">
          No se pudieron cargar los encargos.
          <Button variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
        </div>
      ) : !audits.length ? (
        <EmptyState icon={ClipboardList} title={assignedOnly ? "No tienes auditorías asignadas" : "Aún no hay encargos"}
          description={canCreate ? "Crea un encargo para preparar el primer plan de auditoría." : undefined} />
      ) : (
        <div className="panel">
          <div className={styles.filters}>
            <label className="form-field">Buscar
              <input type="search" className="input" placeholder="Código, título, cliente o auditor" value={filters.search}
                onChange={e => changeFilters({ search: e.target.value })} />
            </label>
            <label className="form-field">Cliente
              <select className="input" value={filters.client} onChange={e => changeFilters({ client: e.target.value })}>
                <option value="">Todos los clientes</option>
                {Array.from(clients, ([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <label className="form-field">Marco
              <select className="input" value={filters.framework} onChange={e => changeFilters({ framework: e.target.value })}>
                <option value="">Todos los marcos</option>
                {Object.entries(frameworks).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="form-field">Estado
              <select className="input" value={filters.status} onChange={e => changeFilters({ status: e.target.value })}>
                <option value="">Todos los estados</option>
                {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span className="muted-small" role="status">{filtered.length} de {audits.length} {audits.length === 1 ? "encargo" : "encargos"}</span>
            <Button variant="link" className="button-sm" disabled={!Object.values(filters).some(Boolean)} onClick={clear}>
              Limpiar filtros
            </Button>
          </div>
          {filtered.length ? <>
            <AuditTable audits={filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)} openId={openId} onOpen={setOpenId}
              onEdit={canCreate ? setEditing : undefined} />
            <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} />
            {opened && <AuditProgram key={opened.id} audit={opened} viewerId={viewerId} isAdmin={isAdmin} />}
          </> : <EmptyState icon={SearchX} title="Ningún encargo coincide" description="Cambia la búsqueda o limpia los filtros." />}
        </div>
      )}
      {canCreate && editing && <AuditEditDialog audit={editing} onClose={() => setEditing(null)} onSaved={() => {
        setEditing(null);
        void queryClient.invalidateQueries({ queryKey: QK.audits(viewerId) });
      }} />}
      {canCreate && creating && <AuditDialog onClose={() => setCreating(false)} onCreated={() => {
        setCreating(false);
        clear();
        void queryClient.invalidateQueries({ queryKey: QK.audits(viewerId) });
      }} />}
    </section>
  );
}

export default function AuditsPage() {
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: QK.me(), queryFn: getMe, retry: false });
  const { nivelDeRuta, cargado } = useMiAcceso();
  const loadingAccess = useIsFetching({ queryKey: QK.myAccess() });
  if (profile.isPending || (!cargado && loadingAccess)) return <Skeleton label="Comprobando acceso a auditorías" />;
  if (profile.isError || !cargado) return (
    <div role="alert" className="state-panel panel-actions items-center">
      No se pudo comprobar tu acceso a auditorías.
      <Button variant="secondary" onClick={() => {
        if (profile.isError) void profile.refetch();
        if (!cargado) void queryClient.invalidateQueries({ queryKey: QK.myAccess() });
      }}>Reintentar</Button>
    </div>
  );
  const { id, role } = profile.data;
  const level = nivelDeRuta("/dashboard/audits");
  const admin = role === "super_admin" || role === "admin";
  if (!id || (!admin && role !== "collaborator") || (level !== "read" && level !== "write")) {
    return <p className="state-panel" role="alert">No tienes acceso a los encargos de auditoría.</p>;
  }
  return <AuditList key={id} viewerId={id} canCreate={admin && level === "write"} assignedOnly={!admin} isAdmin={admin} />;
}
