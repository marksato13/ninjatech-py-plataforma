"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Inbox, Layers, Plus } from "lucide-react";
import { useCommercialAccess } from "@/components/commercial/access";
import { ServiceEditor } from "@/components/dashboard/service-editor";
import { AsignarArea } from "@/components/servicios/areas";
import { BibliotecaOfertas } from "@/components/servicios/biblioteca-ofertas";
import type { Oferta } from "@/components/servicios/ofertas";
import { CatalogoServicios } from "@/components/servicios/catalogo";
import { ConvertirSolicitud } from "@/components/servicios/convertir";
import { ESTADOS, perdida } from "@/components/servicios/datos";
import { NuevoServicio } from "@/components/servicios/nuevo-servicio";
import { TablaSolicitudes } from "@/components/servicios/solicitudes";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { getMisLineas, getServiceRequests, getServices, type ServiceRequestItem } from "@/lib/api";
import { lineInMode, listMode } from "@/lib/dashboard-filters";
import { NOMBRE_MODO, useModo } from "@/lib/modo";
import { QK } from "@/lib/query-keys";

export default function DashboardServicesPage() {
  return <Suspense fallback={<Skeleton label="Cargando servicios" />}><ServiceWorkspace /></Suspense>;
}

function ServiceWorkspace() {
  const { canWrite, canRead, viewer } = useCommercialAccess();
  const canManage = canWrite("services");
  const isSuperAdmin = canManage && viewer.role === "super_admin";
  const canConvert = canManage && canWrite("projects") && canRead("clients");
  const params = useSearchParams();
  const router = useRouter();
  const preferred = useModo();
  const mode = listMode(preferred, params.get("line"));
  const serviceId = params.get("service") ?? "";
  const requestId = params.get("request") ?? "";
  const status = ESTADOS.find((s) => s.id === params.get("status"))?.id ?? "all";
  const inbox = params.has("status") || !!requestId || !!serviceId;
  const [query, setQuery] = useState("");
  const [filtros, setFiltros] = useState({ query: "", publication: "active" });
  const [createOpen, setCreateOpen] = useState(false);
  const [library, setLibrary] = useState(false);
  const [offer, setOffer] = useState<Oferta | null>(null);
  const showLibrary = library && !inbox && canManage;
  const [assigningId, setAssigningId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [conversion, setConversion] = useState<{ request: ServiceRequestItem; open: boolean } | null>(null);

  const catalog = useQuery({ queryKey: QK.services(), queryFn: getServices });
  const lines = useQuery({ queryKey: QK.misLineas(), queryFn: getMisLineas, enabled: mode !== "todo" });
  const queue = useQuery({ queryKey: QK.serviceRequests(), queryFn: getServiceRequests });

  function navigate(state: string, service = "", keepLine = true) {
    const target = new URLSearchParams();
    if (state) target.set("status", state);
    if (service) target.set("service", service);
    if (keepLine && mode !== preferred) target.set("line", mode);
    setLibrary(false);
    if (inbox !== Boolean(state) || requestId) setQuery("");
    router.push(target.size ? `/dashboard/services?${target}` : "/dashboard/services", { scroll: false });
  }

  const services = catalog.data ?? [];
  const serviceMap = new Map(services.map((s) => [s.id, s]));
  const serviceName = (id: number) => serviceMap.get(id)?.title ?? `Servicio #${id}`;
  const scoped = mode !== "todo";
  const lineError = scoped && lines.isError;
  const queueLost = perdida(queue);
  const ready = !!queue.data && !queueLost && (!scoped || lines.isSuccess);
  const requests = ready ? queue.data.filter((r) => lineInMode(lines.data, mode)(r.line_id)).sort((a, b) => b.id - a.id) : [];
  const counts = new Map<number, number>();
  for (const req of requests) counts.set(req.service_id, (counts.get(req.service_id) ?? 0) + 1);

  const search = query.trim().toLocaleLowerCase("es");
  const selected = requests.filter((r) => (!serviceId || String(r.service_id) === serviceId)
    && (!requestId || String(r.id) === requestId)
    && (!search || [`#${r.id}`, r.requester_name, r.requester_email, serviceName(r.service_id)].some((v) => v.toLocaleLowerCase("es").includes(search))));
  const filtered = selected.filter((r) => status === "all" || r.status === status);

  const editing = canManage && editingId !== null ? serviceMap.get(editingId) : undefined;
  const assigning = canManage && assigningId !== null ? serviceMap.get(assigningId) : undefined;
  const asignar = (id: number) => !canManage || !serviceMap.has(id) || serviceMap.get(id)?.area_id ? null : (
    <Button variant="secondary" className="button-sm" aria-label={`Asignar área a ${serviceName(id)}`} onClick={() => setAssigningId(id)}>Asignar área</Button>
  );
  const recargar = () => {
    if (lineError) void lines.refetch();
    if (catalog.isError) void catalog.refetch();
    if (queue.isError) void queue.refetch();
  };

  return (
    <section className="page-stack">
      <div className="section-heading">
        <h2>Servicios</h2>
        {canManage && !inbox && !showLibrary && <Button onClick={() => setCreateOpen(true)}><Plus size={18} aria-hidden="true" />Nuevo servicio</Button>}
      </div>

      <div className="tab-list items-center" role="group" aria-label="Vista de servicios">
        <button type="button" className={`tab ${!inbox && !showLibrary ? "tab-active" : ""}`} aria-pressed={!inbox && !showLibrary} onClick={() => navigate("")}>
          <Layers size={18} aria-hidden="true" />Catálogo
        </button>
        <button type="button" className={`tab ${inbox ? "tab-active" : ""}`} aria-pressed={inbox} onClick={() => navigate("all")}>
          <Inbox size={18} aria-hidden="true" />Solicitudes recibidas
          <span className="tabular-nums">{ready ? requests.length : queue.isError || lineError ? "—" : "…"}</span>
        </button>
        {canManage && <button type="button" className={showLibrary ? "tab tab-active" : "tab"} aria-pressed={showLibrary}
          onClick={() => { if (inbox) navigate(""); setLibrary(true); }}>
          <BookOpen size={18} aria-hidden="true" />Biblioteca de ofertas
        </button>}
        {mode !== preferred && <Button variant="link" onClick={() => navigate(inbox ? "all" : "", "", false)}>Ver todas las líneas</Button>}
        {scoped && <span className="muted-small">Vista {NOMBRE_MODO[mode]}</span>}
      </div>

      {showLibrary ? <BibliotecaOfertas onUse={setOffer} /> : !inbox ? (
        <CatalogoServicios catalog={catalog} mode={mode} filtros={filtros} onFiltros={setFiltros} counts={ready ? counts : undefined}
          asignar={asignar} onEdit={setEditingId} onRequests={(id) => navigate("all", String(id))} />
      ) : queueLost || lineError || perdida(catalog) ? (
        <EmptyState icon={Inbox} title="No se pudieron cargar las solicitudes" action={{ label: "Reintentar", onClick: recargar }} />
      ) : !ready || !catalog.data ? <Skeleton label="Cargando solicitudes" /> : (
        <article className="panel grid min-w-0 gap-4" aria-label="Solicitudes recibidas">
          {(queue.isError || catalog.isError) && <ErrorState onRetry={recargar} retrying={queue.isFetching || catalog.isFetching}>
            No se pudo actualizar. Puede que falten solicitudes recientes.</ErrorState>}
          <div className="filter-bar">
            <label className="form-field">Buscar solicitud
              <input type="search" placeholder="Número, nombre, correo o servicio" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label className="form-field">Servicio
              <select value={serviceId} onChange={(e) => navigate(status, e.target.value)}>
                <option value="">Todos los servicios</option>
                {services.filter((s) => counts.has(s.id) || String(s.id) === serviceId).map((s) => <option value={s.id} key={s.id}>{s.title}</option>)}
              </select>
            </label>
            {(status !== "all" || serviceId || requestId || query) && <Button variant="link" onClick={() => { setQuery(""); navigate("all"); }}>Quitar filtros</Button>}
          </div>
          {requestId ? <p role="status">Solicitud #{requestId}</p> : (
            <div role="group" aria-label="Estado de la solicitud" className="flex flex-wrap gap-2">
              {ESTADOS.map(({ id, label }) => (
                <Button key={id} variant={id === status ? "primary" : "ghost"} aria-pressed={id === status} onClick={() => navigate(id, serviceId)}>
                  {label} <span className="tabular-nums">{id === "all" ? selected.length : selected.filter((r) => r.status === id).length}</span>
                </Button>
              ))}
            </div>
          )}
          {!filtered.length ? (
            <EmptyState icon={Inbox} title={requests.length || requestId || serviceId ? "Ninguna solicitud coincide con los filtros" : "Aún no hay solicitudes"} />
          ) : (
            <TablaSolicitudes requests={filtered} serviceMap={serviceMap} serviceName={serviceName} requestId={requestId} canConvert={canConvert}
              asignar={asignar} onConvert={(request) => setConversion({ request, open: true })} />
          )}
        </article>
      )}

      {assigning && !assigning.area_id && <AsignarArea key={assigning.id} service={assigning} onClose={() => setAssigningId(null)} />}
      {editing && <ServiceEditor key={editing.id} service={editing} services={services} canPublish={isSuperAdmin} onClose={() => setEditingId(null)} />}
      {canConvert && conversion && <ConvertirSolicitud key={conversion.request.id} request={conversion.request} isOpen={conversion.open}
        serviceName={serviceName(conversion.request.service_id)} onClose={() => setConversion({ ...conversion, open: false })} />}
      {canManage && offer && <NuevoServicio isOpen oferta={offer} services={services} canPublish={isSuperAdmin} onClose={() => setOffer(null)}
        onCreated={(created) => { if (offer.parts) setEditingId(created.id); setOffer(null); setLibrary(false); setFiltros({ query: "", publication: "all" }); }} />}
      {canManage && <NuevoServicio isOpen={createOpen} canPublish={isSuperAdmin} onClose={() => setCreateOpen(false)} onCreated={(created) => {
        setCreateOpen(false);
        setFiltros({ query: "", publication: created.active ? "active" : "inactive" });
      }} />}
    </section>
  );
}
