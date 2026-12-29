import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { cargarRequisitos } from "./soporte/requisitos.mjs";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";
import { cargarSeguimiento } from "./soporte/seguimiento.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const ts = require("typescript");

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => fixtures[name] ?? estados[name] ?? require(name));
  return exports;
}

const { QK } = load("lib/query-keys.ts", { "@/lib/auth": {} });
const shared = {
  "@/lib/query-keys": { QK }, "@/lib/alerts": {}, "@/lib/api/project-plan": {},
  "@/lib/session-expired": { ApiError: Error }, "@/components/ui/modal": { Modal: () => null },
  "next/link": ({ href, children }) => React.createElement("a", { href }, children),
  "next/navigation": { useParams: () => ({ projectId: "317" }), useSearchParams: () => new URLSearchParams() },
};
const { SeguimientoVista } = cargarSeguimiento(load, "", {
  ...shared, "@/lib/auth": {}, "@/lib/api/tracking": {}, "@/lib/validation": {},
  "@/lib/phase-progress": load("lib/phase-progress.ts"),
  "@/lib/upcoming-tasks": load("lib/upcoming-tasks.ts"),
  "./project-alliances": { ProjectAlliances: () => null },
  "./project-inbox": { ProjectInbox: () => null },
});
const { default: Center } = load("app/(admin)/dashboard/projects/[projectId]/centro/page.tsx", {
  ...shared, "@/lib/api/requisitos": {},
  "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => "read" }) },
  "@/components/tracking/seguimiento-vista": { SeguimientoVista },
  "@/components/tracking/project-issues": { ProjectIssues: () => null },
  "@/components/tracking/team-project-issues": { TeamProjectIssues: () => null },
  "@/lib/auth": { getStoredUser: () => ({ role: "admin" }) },
  "@/components/tracking/project-estimate": { ProjectEstimate: () => null },
  "@/components/tracking/hitos-de-pago": { HitosDePago: () => null },
});
const { Requisitos } = cargarRequisitos(load, {
  ...shared, "@/lib/api": {}, "@/lib/api/requisitos": {},
  "@/components/portal/etiquetas": load("components/portal/etiquetas.ts"),
  "@/components/proyectos/evidencias": { useProjectEvidence: () => ({ query: {}, items: [] }) },
});
const { PlanProyecto } = load("components/proyectos/plan.tsx", {
  ...shared, "@/lib/labels": load("lib/labels.ts"), "./plan-borrador": {}, "./plan-dialogos": {},
});

const previous = { id: 80, number: 1, status: "aprobado", items: [] };
const latest = { id: 95, number: 2, status: "enviado", items: [], summary: "Confirmar la entrega" };
const pending = {
  project_id: 317, can_write: false, can_send: false, can_decide: false,
  approval: { phase: "planificacion", representative_assigned: true, status: "pending" },
  approved_number: 1, versions: [latest, previous],
};

function project(canManage = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  client.setQueryData(QK.tracking(317), {
    id: 317, name: "Piloto", status: "active", line: "dev", can_manage: canManage,
    phases: [], devices: [], team: [], updates: [], next_up: [], now: [], progress_percent: 0, tasks_done: 0, tasks_total: 0,
  });
  function render(component, props = {}) {
    return renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
      React.createElement(component, { projectId: 317, ...props })));
  }
  return { client, render };
}

test("el Centro distingue la versión enviada de la aprobación anterior y enlaza a Requisitos", () => {
  const { client, render } = project();
  client.setQueryData(QK.levantamiento(317), pending);
  const html = render(Center);
  assert.match(html, /Última versión v2.*Esperando respuesta.*Aprobación anterior · v1/s);
  assert.match(html, /href="\/dashboard\/projects\/317\?tab=requirements">Ver requisitos/);
  assert.doesNotMatch(html, /Aprobar requisitos|Pedir cambios/);
  client.setQueryData(QK.levantamiento(317), { ...pending, approved_number: 2, versions: [{ ...latest, status: "aprobado" }, previous] });
  const approved = render(Center);
  assert.match(approved, /Última versión v2.*Aprobada/s);
  assert.doesNotMatch(approved, /Aprobación anterior|Esperando respuesta/);
});

test("el Centro diferencia carga, lista vacía y error sin mostrar una aprobación en caché como vigente", async () => {
  const { client, render } = project();
  const queryKey = QK.levantamiento(317);
  assert.match(render(Center), /Cargando estado de requisitos/);
  client.setQueryData(queryKey, { versions: [] });
  assert.match(render(Center), /Aún no hay versiones de requisitos/);
  client.setQueryData(queryKey, pending);
  await assert.rejects(client.fetchQuery({ queryKey, queryFn: async () => { throw new Error("503"); } }), /503/);
  const failed = render(Center);
  assert.match(failed, /role="alert">No pudimos cargar el estado de requisitos/);
  assert.doesNotMatch(failed, /Aún no hay versiones|Última versión|Aprobación anterior/);
});

test("el seguimiento del cliente y el Centro sin gestión omiten el resumen interno", () => {
  const { client, render } = project(false);
  assert.doesNotMatch(render(Center), /Estado de requisitos|Ver requisitos/);
  assert.equal(client.getQueryState(QK.levantamiento(317)), undefined);
  const portal = project().render(SeguimientoVista, {
    modo: "cliente", proyectoId: 317, teamSummary: () => "Resumen interno",
  });
  assert.match(portal, /Piloto/);
  assert.doesNotMatch(portal, /Resumen interno/);
});

test("solo el representante puede aprobar o pedir cambios en el portal sobre la versión enviada", () => {
  const { client, render } = project();
  function view(overrides, modo = "cliente") {
    client.setQueryData(QK.levantamiento(317), { ...pending, ...overrides });
    return render(Requisitos, { modo });
  }
  const reader = view({});
  assert.match(reader, /Solo el representante designado/);
  assert.doesNotMatch(reader, /Aprobar requisitos|Pedir cambios/);
  const representative = view({ can_decide: true });
  assert.match(representative, /Versión 2.*Esperando respuesta.*Versión anterior aprobada · v1/s);
  assert.match(representative, /Aprobar requisitos.*Pedir cambios/s);
  assert.doesNotMatch(representative, /Guardar configuración|Sigue vigente la versión 1/);
  assert.doesNotMatch(view({ can_decide: true }, "equipo"), /Aprobar requisitos|Pedir cambios/);
  for (const status of ["aprobado", "observado"]) {
    assert.doesNotMatch(view({ can_decide: true, versions: [{ ...latest, status }] }), /Aprobar requisitos|Pedir cambios/);
  }
  assert.equal(view({ versions: [] }), "");
});

test("el equipo configura la etapa y el representante solo cuando puede enviar requisitos", () => {
  const { client, render } = project();
  client.setQueryData(QK.requirementApproval(317), {
    phase: "planificacion", representative_id: 41,
    phases: [{ key: "planificacion", label: "Planificación" }], candidates: [{ id: 41, name: "Rosa" }],
  });
  client.setQueryData(QK.levantamiento(317), pending);
  assert.doesNotMatch(render(Requisitos, { modo: "equipo" }), /Guardar configuración/);
  client.setQueryData(QK.levantamiento(317), { ...pending, can_send: true });
  const admin = render(Requisitos, { modo: "equipo" });
  assert.match(admin, /Sin aprobación obligatoria/);
  assert.match(admin, /<option value="planificacion" selected="">Planificación/);
  assert.match(admin, /<option value="41" selected="">Rosa/);
  assert.match(admin, /Guardar configuración/);
});

test("el Plan respeta el bloqueo de aprobación sin reabrir pasos cerrados ni impedir asignaciones", () => {
  const { client, render } = project();
  function plan(blocked, admin) {
    const next = { id: 2, title: "Preparar entrega", phase: "implementacion", status: "pending", owner_user_id: 7,
      required: true, approval_blocked: blocked, missing: [] };
    client.setQueryData(QK.projectPlan(317), {
      phase: "planificacion", can_manage: admin, next_action: next, required_closed: 1, required_total: 2,
      approved: { revision: 1, formality_level: "basica", steps: [
        { id: 1, title: "Revisar alcance", phase: "planificacion", status: "done", required: true }, next,
      ] },
    });
    return render(PlanProyecto, { userId: 7, admin });
  }
  for (const admin of [true, false]) {
    const blocked = plan(true, admin);
    assert.match(blocked, /Revisar alcance.*Cerrado.*Preparar entrega.*Falta la aprobación de los requisitos/s);
    assert.doesNotMatch(blocked, />Iniciar<|>Cerrar paso<|>Omitir</);
    if (admin) assert.match(blocked, />Asignar</);
    const allowed = plan(false, admin);
    assert.match(allowed, />Iniciar<.*>Cerrar paso</s);
    assert.equal(allowed.includes(">Omitir<"), admin);
  }
});
