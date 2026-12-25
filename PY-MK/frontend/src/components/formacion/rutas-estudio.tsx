"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Compass, ExternalLink, Lock, LockOpen } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getUserCertifications } from "@/lib/api/skills";
import {
  getMisInscripciones, getPlan, getPlanes, getStudyRepositoryRequests, inscribirse,
  type PlanDetalle, type PlanResumen, type RepositoryAccess, type RepositoryAccessDecision, type StudyModuleDetail,
} from "@/lib/api/study";
import { getStoredUser, isAdminRole } from "@/lib/auth";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";
import { isTechnologyLine, TECHNOLOGY_LINES } from "@/lib/tecnologias-info";

import s from "./formacion.module.css";
import {
  AUDIENCE_LABELS, AssignPlanDialog, EditModuleLinkDialog, EditPlanDialog, RepositoryRequestDialog, ResolveRepositoryDialog,
} from "./ruta-dialogos";
import { MyStudyProgress, TeamStudyProgress } from "./study-progress";
import { plataformaDe } from "./utils";
import { LoadingState } from "@/components/ui/query-state";

const LINE_FILTERS = [["", "Todas"], ...Object.entries(TECHNOLOGY_LINES)];
const PROVIDER_FILTERS = [["", "Todas"], ["fabricante", "Fabricante"], ["ninjatech", "NinjaTech"]];
const REQUEST_LABELS = { pendiente: "Pendiente", concedido: "Concedido", rechazado: "Rechazado" } as const;
const NUMBER_FORMAT = new Intl.NumberFormat("es");
const MARKS = /\p{M}/gu;
const normal = (text: string) => text.trim().toLowerCase().normalize("NFD").replace(MARKS, "");

function focusPlan(node: HTMLElement | null) {
  if (!node) return;
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block: "start" });
}

function replaceFilters(values: Record<string, string>) {
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(values)) {
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  }
  window.history.replaceState(null, "", url);
}

function FilterChips({ label, options, value, onChange }: {
  label: string;
  options: string[][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className={s.studyFilter}>
      <legend>{label}</legend>
      <div className={s.lineChips}>
        {options.map(([id, name]) => (
          <button key={id} type="button" className={s.lineFilter} aria-pressed={id === value} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function ListError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className={s.actions}>
      <p className="form-error" role="alert">{message}</p>
      <button type="button" className="button button-secondary" onClick={retry}>Reintentar</button>
    </div>
  );
}

function ExternalResource({ url, label }: { url: string; label: string }) {
  return (
    <a className={s.detailLink} href={url} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={16} aria-hidden="true" /> {label}
    </a>
  );
}

function RouteBadges({ plan }: { plan: PlanResumen }) {
  return (
    <div className={s.chips}>
      <span className={s.detailBadge}>{isTechnologyLine(plan.line) ? TECHNOLOGY_LINES[plan.line] : "Sin línea"}</span>
      <span className={s.detailBadge}>{plan.provider === "ninjatech" ? "Ruta NinjaTech" : "Certificación oficial"}</span>
      <span className={s.detailBadge}>{AUDIENCE_LABELS[plan.audience ?? "colaborador"]}</span>
    </div>
  );
}

function RouteCard({ plan, href, enrolled, obtained, repositoryVisible, selected }: {
  plan: PlanResumen;
  href: string;
  enrolled: boolean;
  obtained: boolean;
  repositoryVisible: boolean;
  selected: boolean;
}) {
  const RepoIcon = repositoryVisible ? LockOpen : Lock;
  return (
    <article className={s.ruta} data-selected={selected}>
      <RouteBadges plan={plan} />
      <h4 id={`ruta-${plan.id}`}>{plan.name}</h4>
      <p className="muted-small">
        {[
          plan.vendor ?? plan.area,
          plan.exam_code ? `examen ${plan.exam_code}` : null,
          plan.estimated_hours == null ? "Horas por definir" : `${NUMBER_FORMAT.format(plan.estimated_hours)} h`,
          `${NUMBER_FORMAT.format(plan.modules_count)} ${plan.modules_count === 1 ? "módulo" : "módulos"}`,
        ].filter(Boolean).join(" · ")}
      </p>
      {plan.description ? <p className={s.studyDescription}>{plan.description}</p> : null}
      <div className={s.actions}>
        {obtained ? <span className={`${s.estado} ${s.ok}`}>Certificado obtenido</span>
          : enrolled ? <span className={`${s.estado} ${s.pendiente}`}>En preparación</span> : null}
        {plan.has_repository ? (
          <span className={s.detailBadge}>
            <RepoIcon size={14} aria-hidden="true" />
            {repositoryVisible ? "Repositorio visible" : "Repositorio bloqueado"}
          </span>
        ) : null}
      </div>
      <div className={s.actions}>
        <Link className="button button-secondary" href={href} scroll={false} aria-current={selected ? "true" : undefined}
          aria-describedby={`ruta-${plan.id}`}>Ver ruta</Link>
      </div>
    </article>
  );
}

type RouteDialog = { kind: "edit" | "assign" | "request" } | { kind: "module"; module: StudyModuleDetail };

function RouteDetail({ plan, canInstruct, userId, enrolled, access, enroll, enrollmentPending }: {
  plan: PlanDetalle;
  canInstruct: boolean;
  userId: number | undefined;
  enrolled: boolean;
  access: ReturnType<typeof useRepositoryRequests>;
  enroll?: () => void;
  enrollmentPending: boolean;
}) {
  const [dialog, setDialog] = useState<RouteDialog | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const platform = plataformaDe(plan.vendor, plan.name, plan.target_certification);
  const ownRequests = access.data?.filter((item) => item.plan_id === plan.id && item.user_id === userId) ?? [];
  const ownRequest = ownRequests.find((item) => item.status === "concedido")
    ?? ownRequests.find((item) => item.status === "pendiente")
    ?? ownRequests.reduce<RepositoryAccess | undefined>((latest, item) => !latest || item.id > latest.id ? item : latest, undefined);
  const showRequest = enrolled && !plan.repository_locked && access.isSuccess && (!ownRequest || ownRequest.status === "rechazado");
  const close = () => {
    setDialog(null);
    requestAnimationFrame(() => { if (document.activeElement === document.body) title.current?.focus(); });
  };

  return (
    <div className={s.studyDetail}>
      <RouteBadges plan={plan} />
      {plan.description ? <p>{plan.description}</p> : null}
      <div className={s.actions}>
        {platform ? <ExternalResource url={platform.url} label={platform.nombre} /> : null}
        {enroll ? (
          <button className="button button-primary" type="button" onClick={enroll} disabled={enrollmentPending}>
            {enrollmentPending ? "Marcando ruta…" : "Me estoy preparando"}
          </button>
        ) : null}
        {!enrolled && plan.audience === "cliente" ? <span className="muted-small">La asigna un admin</span> : null}
        {canInstruct ? (
          <>
            <button className="button button-secondary" type="button" onClick={() => setDialog({ kind: "edit" })}>Editar ruta</button>
            <button className="button button-secondary" type="button" onClick={() => setDialog({ kind: "assign" })}>Asignar</button>
          </>
        ) : null}
      </div>

      <section className={s.detailSection}>
        <h4>Módulos</h4>
        {plan.modules.length ? (
          <ol className={s.studyModules}>
            {plan.modules.map((module) => (
              <li key={module.id}>
                <h5 id={`modulo-${module.id}`}>{module.title}</h5>
                {module.objective ? <p className="muted-small">{module.objective}</p> : null}
                <div className={s.actions}>
                  {module.resource_url ? <ExternalResource url={module.resource_url} label="Ver material" /> : null}
                  {canInstruct ? (
                    <button className="button button-secondary" type="button" aria-describedby={`modulo-${module.id}`}
                      onClick={() => setDialog({ kind: "module", module })}>Editar enlace</button>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        ) : <p className="muted-small">Esta ruta todavía no tiene módulos.</p>}
      </section>

      {plan.has_repository ? (
        <section className={s.detailSection}>
          <h4 ref={title} tabIndex={-1}>Repositorio de la ruta</h4>
          {plan.repository_url ? <ExternalResource url={plan.repository_url} label="Abrir repositorio" /> : null}
          {plan.repository_locked ? <p>Inscríbete para ver el repositorio y pedir acceso.</p> : null}
          {enrolled && access.isPending ? <p role="status">Cargando pedido de acceso…</p> : null}
          {enrolled && access.isError ? (
            <ListError message="No se pudo consultar tu pedido de acceso." retry={() => void access.refetch()} />
          ) : null}
          {ownRequest ? <p role="status">Pedido de acceso · <strong>{REQUEST_LABELS[ownRequest.status]}</strong></p> : null}
          {showRequest ? (
            <div className={s.actions}>
              <button type="button" className="button button-primary" onClick={() => setDialog({ kind: "request" })}>Pedir acceso</button>
            </div>
          ) : null}
        </section>
      ) : null}

      {canInstruct && dialog?.kind === "edit" ? <EditPlanDialog plan={plan} close={close} /> : null}
      {canInstruct && dialog?.kind === "assign" ? <AssignPlanDialog plan={plan} close={close} /> : null}
      {canInstruct && dialog?.kind === "module" ? <EditModuleLinkDialog module={dialog.module} close={close} /> : null}
      {dialog?.kind === "request" ? <RepositoryRequestDialog plan={plan} close={close} /> : null}
    </div>
  );
}

function useRepositoryRequests(enabled: boolean) {
  return useQuery({ queryKey: QK.studyRepositoryAccess(), queryFn: getStudyRepositoryRequests, enabled });
}

function RepositoryRequests({ requests }: { requests: ReturnType<typeof useRepositoryRequests> }) {
  const [dialog, setDialog] = useState<{ request: RepositoryAccess; status: RepositoryAccessDecision } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const rows = (requests.data ?? []).slice().sort((a, b) =>
    Number(b.status === "pendiente") - Number(a.status === "pendiente") || b.id - a.id);
  const close = () => {
    setDialog(null);
    requestAnimationFrame(() => { if (document.activeElement === document.body) title.current?.focus(); });
  };

  return (
    <section className={`panel ${s.studyDetail}`}>
      <h3 ref={title} tabIndex={-1}>Pedidos de acceso a repositorios</h3>
      {requests.isPending ? <p role="status">Cargando pedidos…</p> : null}
      {requests.isError ? <ListError message="No se pudieron cargar los pedidos." retry={() => void requests.refetch()} /> : null}
      {requests.isSuccess && !rows.length ? (
        <EmptyState icon={Lock} title="Todavía no hay pedidos" description="Aquí aparecerán los pedidos de las personas inscritas." />
      ) : null}
      {rows.length ? (
        <ul className={s.studyRequests}>
          {rows.map((request) => (
            <li key={request.id} className={s.ruta}>
              <div className={s.actions}>
                <h4 id={`pedido-${request.id}`}>{request.plan_name} · {request.user_name}</h4>
                <span className={s.detailBadge}>{REQUEST_LABELS[request.status]}</span>
              </div>
              <p translate="no">@{request.github_user}</p>
              {request.note ? <p className="muted-small">{request.note}</p> : null}
              {request.status === "pendiente" ? (
                <div className={s.actions}>
                  <button className="button button-secondary" type="button" aria-describedby={`pedido-${request.id}`}
                    onClick={() => setDialog({ request, status: "concedido" })}>Conceder</button>
                  <button className="button button-ghost" type="button" aria-describedby={`pedido-${request.id}`}
                    onClick={() => setDialog({ request, status: "rechazado" })}>Rechazar</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {dialog ? <ResolveRepositoryDialog {...dialog} close={close} /> : null}
    </section>
  );
}

export function RutasEstudio({ userId }: { userId: number | undefined }) {
  const role = getStoredUser()?.role;
  const admin = isAdminRole(role ?? "");
  const { tienePermiso, cargado } = useMiAcceso();
  // Con el acceso cargado manda el permiso (a un admin se le puede quitar); si no carga, el rol.
  const canInstruct = cargado ? tienePermiso("training.instructor") : admin;
  const params = useSearchParams();
  const pathname = usePathname();
  const selectedSlug = params.get("ruta");
  const lineParam = params.get("linea");
  const line = isTechnologyLine(lineParam) ? lineParam : undefined;
  const providerParam = params.get("proveedor");
  const provider = providerParam === "fabricante" || providerParam === "ninjatech" ? providerParam : "";
  const search = params.get("busqueda") ?? "";
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // El historial de Next se actualiza en una transición. Conserva lo que ya se escribió en el campo.
    const currentSearch = new URLSearchParams(window.location.search).get("busqueda") ?? "";
    if (input.current && currentSearch === search && input.current.value !== search) input.current.value = search;
  }, [search]);

  const client = useQueryClient();
  const plans = useQuery({
    queryKey: line ? QK.studyPlansByLine(line) : QK.studyPlans(),
    queryFn: () => getPlanes(line),
  });
  const allPlans = useQuery({
    queryKey: QK.studyPlans(), queryFn: () => getPlanes(), enabled: Boolean(line && selectedSlug),
  });
  const enrollments = useQuery({ queryKey: QK.studyMe(), queryFn: getMisInscripciones });
  const certifications = useQuery({ queryKey: QK.certifications(), queryFn: getUserCertifications, enabled: role !== "client" });

  const selected = (line ? allPlans.data : plans.data)?.find((plan) => plan.slug === selectedSlug);
  const lookup = line ? allPlans : plans;
  const detail = useQuery({
    queryKey: QK.studyPlan(selected?.id),
    queryFn: selected ? () => getPlan(selected.id) : skipToken,
  });
  const enrolledIds = new Set(enrollments.data?.map((item) => item.plan_id));
  const enrolled = selected ? enrolledIds.has(selected.id) : false;
  const access = useRepositoryRequests(canInstruct || Boolean(selected?.has_repository));
  const obtainedNames = new Set((certifications.data ?? [])
    .filter((item) => item.user_id === userId && item.effective_status === "approved").map((item) => normal(item.name)));

  const enrollment = useMutation({
    mutationFn: (id: number) => inscribirse(id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: QK.studyAll() });
      notifySuccess("Ruta marcada", "Puedes consultar el material disponible en el detalle.");
    },
    onError: (error) => notifyError("No se pudo marcar la ruta", error.message),
  });

  const term = normal(search);
  const visible = (plans.data ?? []).filter((plan) =>
    (!provider || (plan.provider ?? "fabricante") === provider)
    && (!term || normal([plan.name, plan.description, plan.vendor, plan.area, plan.exam_code, plan.target_certification].join(" ")).includes(term)));
  const filtered = Boolean(line || provider || term);
  const clearFilters = () => {
    replaceFilters({ linea: "", proveedor: "", busqueda: "" });
    if (input.current) input.current.value = "";
  };
  const routeHref = (slug: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (slug) next.set("ruta", slug);
    else next.delete("ruta");
    return `${pathname}?${next.toString()}`;
  };
  const canEnroll = selected && enrollments.isSuccess && !enrolled && selected.audience !== "cliente"
    && (admin || role === "collaborator");

  return (
    <div className={`page-stack ${s.studyRoutes}`}>
      {enrollments.isPending ? <p role="status">Cargando inscripciones…</p> : null}
      {enrollments.isError ? <ListError message="No se pudieron cargar tus inscripciones." retry={() => void enrollments.refetch()} /> : null}
      {enrollments.data?.length ? <MyStudyProgress enrollments={enrollments.data} /> : null}
      <section className={`panel ${s.studyDetail}`} aria-labelledby="rutas-formacion">
        <h3 id="rutas-formacion">Rutas de formación</h3>
        <FilterChips label="Línea" options={LINE_FILTERS} value={line ?? ""} onChange={(value) => replaceFilters({ linea: value })} />
        <FilterChips label="Proveedor" options={PROVIDER_FILTERS} value={provider} onChange={(value) => replaceFilters({ proveedor: value })} />
        <div className={s.studyField}>
          <label htmlFor="buscar-ruta">Buscar rutas</label>
          <input className={s.buscar} id="buscar-ruta" name="busqueda" autoComplete="off" type="search"
            ref={input} defaultValue={search} onChange={(event) => replaceFilters({ busqueda: event.target.value })} />
        </div>
      </section>

      {selectedSlug ? (
        <section key={selectedSlug} className={`panel ${s.studyDetail}`} aria-labelledby="detalle-ruta">
          <div className={s.actions}>
            <h3 id="detalle-ruta" ref={focusPlan} tabIndex={-1}>{selected?.name ?? "Detalle de la ruta"}</h3>
            <Link className="button button-secondary" href={routeHref(null)} scroll={false}>Cerrar detalle</Link>
          </div>
          {!selected && lookup.isPending ? <p role="status">Buscando ruta…</p> : null}
          {!selected && lookup.isError ? <ListError message="No se pudo buscar la ruta." retry={() => void lookup.refetch()} /> : null}
          {!selected && lookup.isSuccess ? <EmptyState icon={Compass} title="Ruta no disponible" description="Puedes abrir otra ruta del listado." /> : null}
          {selected && detail.isPending ? <p role="status">Cargando detalle…</p> : null}
          {detail.isError ? <ListError message="No se pudo cargar el detalle de la ruta." retry={() => void detail.refetch()} /> : null}
          {detail.data ? (
            <RouteDetail plan={detail.data} canInstruct={canInstruct} userId={userId} enrolled={enrolled} access={access}
              enroll={selected && canEnroll ? () => enrollment.mutate(selected.id) : undefined} enrollmentPending={enrollment.isPending} />
          ) : null}
        </section>
      ) : null}

      {plans.isPending ? <LoadingState>Cargando rutas…</LoadingState> : null}
      {plans.isError ? <ListError message="No se pudieron cargar las rutas." retry={() => void plans.refetch()} /> : null}
      {plans.isSuccess && !visible.length ? (
        <EmptyState icon={Compass} title={filtered ? "Ninguna ruta coincide con los filtros" : "Todavía no hay rutas disponibles"}
          description={filtered ? "Prueba otra búsqueda o quita los filtros." : "Aquí aparecerán las rutas disponibles para tu cuenta."}>
          {filtered ? <button className="button button-secondary" type="button" onClick={clearFilters}>Limpiar filtros</button> : null}
        </EmptyState>
      ) : null}
      {plans.isSuccess && visible.length ? (
        <p className="sr-only" role="status">{visible.length === 1 ? "1 ruta disponible" : `${NUMBER_FORMAT.format(visible.length)} rutas disponibles`}</p>
      ) : null}
      {visible.length ? (
        <div className={s.studyGrid}>
          {visible.map((plan) => (
            <RouteCard key={plan.id} plan={plan} href={routeHref(plan.slug)} enrolled={enrolledIds.has(plan.id)}
              obtained={Boolean(plan.target_certification && obtainedNames.has(normal(plan.target_certification)))}
              repositoryVisible={canInstruct || enrolledIds.has(plan.id)} selected={selectedSlug === plan.slug} />
          ))}
        </div>
      ) : null}
      {canInstruct ? <TeamStudyProgress userId={userId} /> : null}
      {canInstruct ? <RepositoryRequests requests={access} /> : null}
    </div>
  );
}
