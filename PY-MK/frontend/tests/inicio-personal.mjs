import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { QueryClient, QueryObserver } = require("@tanstack/react-query");
const folder = "components/dashboard/inicio";
const compiled = new Map();

function load(file, fixtures) {
  if (!compiled.has(file)) {
    const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
      fileName: file,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    compiled.set(file, compileFunction(outputText, ["exports", "require"]));
  }
  const exports = {};
  compiled.get(file)(exports, name => fixtures[name] ?? require(name));
  return exports;
}

const tasksRoute = "/dashboard/mis-tareas";
const ordersRoute = "/dashboard/mis-ordenes";
const ticketsRoute = "/dashboard/support-tickets";
const routes = {
  collaborator: ["/dashboard", tasksRoute, ordersRoute, ticketsRoute],
  client: ["/portal", "/portal/projects", "/portal/tickets", "/portal/documents", "/portal/inventory", "/portal/services"],
  partner: ["/portal/projects"],
};
const doc = { id: 2, title: "Acta", enabled: true, status: "active", visibility: "client", expired: false };
const tasks = [
  { id: 1, assigned_user_id: 11, status: "pending", title: "Revisar" },
  { id: 2, assigned_user_id: 11, status: "in_progress", title: "Preparar" },
  { id: 3, assigned_user_id: 11, status: "done", title: "Finalizada" },
  { id: 4, assigned_user_id: 20, status: "pending", title: "Ajena" },
];
const tickets = [
  { id: 7, assigned_to: 11, status: "open", priority: "critical", title: "Urgente" },
  { id: 8, assigned_to: 20, status: "pending", title: "Otro ticket" },
  { id: 9, assigned_to: 11, status: "closed", title: "Cerrado" },
];

function render(role, { path = role === "partner" ? "projects" : "home", visible = routes[role],
  menuRole = role, blocked = [], failed = [], pending = [], data = {} } = {}) {
  const viewer = { id: 11, role };
  const api = new Proxy({}, { get: (_, method) => () => method });
  const enabled = [];
  const client = new QueryClient();
  const values = {
    getMe: viewer, getAlerts: [],
    getMiAcceso: { role, menus: Object.fromEntries(routes.collaborator.map(route => [route, "read"])) },
    getMisMenus: { role: menuRole, portal: visible, staff: visible, blocked },
    getProjectDocs: [doc], getProjects: [], getDevices: [], getAllianceProjects: [],
    getProjectTasks: tasks, getSupportTickets: tickets, getWorkOrders: [], ...data,
  };
  const fixtures = {
    "@/lib/api": api,
    "@/lib/capsulas": { rutaDisponible: () => true },
    "@/lib/hooks/use-pending-approvals": { TRAINING_PATH: "/dashboard/formacion" },
    "@/lib/api/alliances": api,
    "@/lib/auth": { getStoredUser: () => viewer },
    "@/components/dashboard/portal-guard": { usePortalUser: () => viewer },
    "@/components/dashboard/inicio/goal": { Goal: ({ metric, label, direction, value }) =>
      React.createElement("output", { "aria-label": label }, `${metric}/${direction}/${value ?? "sin dato"}`) },
    "@/components/portal/proyecto-resumen": { ProyectoResumen: ({ proyecto }) => proyecto.name },
    "@/components/portal/filtro-lista": { coincide: () => true, FiltroLista: () => null, SinResultados: () => null,
      useFiltroUrl: () => ({ q: "", estado: "", hay: false, cambiar() {}, limpiar() {} }) },
    "@/components/portal/etiquetas": { hace: () => "ayer", fecha: () => "lunes" },
    "@/components/portal/portal.module.css": {}, "./personal.module.css": {},
    "next/link": ({ href, children }) => React.createElement("a", { href }, children),
    "@tanstack/react-query": {
      useQuery(options) {
        const name = options.queryFn({ signal: AbortSignal.timeout(1000) });
        assert.ok(Object.hasOwn(values, name), `Consulta inesperada: ${name}`);
        if (options.enabled !== false) enabled.push(name);
        const { queryKey } = options;
        // Incluso una consulta deshabilitada puede conservar datos de una lectura anterior.
        if (!pending.includes(name)) client.setQueryData(queryKey, values[name]);
        if (failed.includes(name)) client.getQueryCache().find({ queryKey }).setState({
          status: "error", error: new Error("Acceso revocado"),
        });
        return new QueryObserver(client, options).getCurrentResult();
      },
    },
  };
  fixtures["@/lib/dashboard-filters"] = load("lib/dashboard-filters.ts", { "@/lib/lineas": {}, "@/lib/modo": {} });
  fixtures["./gestion"] = load(`${folder}/gestion.ts`, fixtures);
  fixtures["@/lib/query-keys"] = load("lib/query-keys.ts", fixtures);
  fixtures["@/components/dashboard/inicio/personal-chart"] = fixtures["./personal-chart"] =
    load(`${folder}/personal-chart.tsx`, fixtures);
  fixtures["@/components/dashboard/inicio/personal-portal"] = load(`${folder}/personal-portal.tsx`, fixtures);
  const Component = role === "collaborator"
    ? load(`${folder}/personal-dashboard.tsx`, fixtures).PersonalDashboard
    : path === "projects" ? load("app/(portal)/portal/projects/page.tsx", fixtures).default
      : load("components/dashboard/portal-shell.tsx", fixtures).PortalShell;
  const html = renderToStaticMarkup(React.createElement(Component));
  client.clear();
  return { html, enabled };
}

test("Mi trabajo cuenta solo asignaciones propias y abre la tarea o el ticket concreto", () => {
  const { html } = render("collaborator", { data: { getWorkOrders: [
    { status: "on_hold", assigned_to: 11 }, { status: "on_hold", assigned_to: 20 },
    { status: "closed", assigned_to: 11 },
  ] } });
  assert.match(html, /work\/max\/2/);
  assert.match(html, /En pausa <b>1<\/b>/);
  assert.match(html, /Tareas internas<\/strong>.*?Total <\/span>3<\/b>/);
  assert.match(html, /mis-tareas\?tarea=1/);
  assert.match(html, /support-tickets\?ticket=7/);
  assert.doesNotMatch(html, /Ajena|Otro ticket|Cerrado|Finalizada|tarea=4/);
});

test("Mi trabajo reutiliza la campana para avisar de certificaciones propias mientras Formación esté habilitada", () => {
  const route = "/dashboard/formacion";
  const visible = [...routes.collaborator, route];
  const certification = {
    type: "certification_expiring", entity_type: "user_certification", severity: "warning",
    entity_id: 12, line_id: null, created_at: "2026-12-14T05:00:00Z", message: "Redes vence mañana.",
  };
  const data = {
    getAlerts: [certification, { ...certification, entity_id: 13, message: "Cloud vence en 7 días." },
      { ...certification, type: "license_expired", message: "Licencia vencida" }],
    getMiAcceso: { role: "collaborator", menus: { [route]: "read" } },
  };
  const { html, enabled } = render("collaborator", { visible, data });
  assert.equal(html.match(/href="\/dashboard\/formacion"/g).length, 2);
  assert.match(html, /Redes vence mañana/);
  assert.match(html, /Cloud vence en 7 días/);
  assert.doesNotMatch(html, /Licencia vencida|tab=equipo/);
  assert.ok(!enabled.includes("getAlerts"));
  for (const option of [{ visible: routes.collaborator }, { blocked: [route] }, { failed: ["getAlerts"] },
    { data: { ...data, getMiAcceso: { role: "collaborator", menus: { [route]: "none" } } } }]) {
    assert.doesNotMatch(render("collaborator", { visible, data, ...option }).html, /Redes vence|Cloud vence|formacion/);
  }
});

test("una ruta oculta o bloqueada tampoco aporta cifras de caché al colaborador", () => {
  const { html, enabled } = render("collaborator", { visible: [ordersRoute, tasksRoute], blocked: [tasksRoute] });
  assert.deepEqual(enabled, ["getMe", "getMisMenus", "getMiAcceso", "getWorkOrders"]);
  assert.match(html, /No tienes órdenes activas/);
  assert.doesNotMatch(html, /work\/max|Tickets|Tareas|Revisar|Urgente/);
});

test("el nivel individual prevalece aunque el menú del colaborador siga visible", () => {
  const { html, enabled } = render("collaborator", { data: {
    getMiAcceso: { role: "collaborator", menus: { [tasksRoute]: "none", [ticketsRoute]: "write" } },
  } });
  assert.deepEqual(enabled, ["getMe", "getMisMenus", "getMiAcceso", "getSupportTickets"]);
  assert.match(html, /Urgente/);
  assert.doesNotMatch(html, /work\/max|Órdenes|Tareas internas|Preparar/);
});

test("el cliente solo revisa entregables vigentes, visibles y sin decisión", () => {
  const { html } = render("client", { data: { getProjectDocs: [
    doc, { ...doc, title: "Borrador", status: "draft" }, { ...doc, title: "Inactivo", enabled: false },
    { ...doc, title: "Interno", visibility: "internal" }, { ...doc, title: "Antiguo", expired: true },
    { ...doc, title: "Rechazado", client_decision: "changes_requested" },
    { ...doc, title: "Conforme", client_decision: "approved" },
  ] } });
  assert.match(html, /client\/max\/1/);
  assert.match(html, /Revisar Acta/);
  assert.match(html, /Responder el ticket #8/);
  assert.doesNotMatch(html, /Borrador|Inactivo|Interno|Antiguo|Rechazado|Conforme/);
});

test("los módulos ocultos del cliente no consultan, muestran metas ni enlazan datos anteriores", () => {
  const { html, enabled } = render("client", { visible: ["/portal", "/portal/projects"] });
  assert.deepEqual(enabled, ["getMisMenus", "getProjects"]);
  assert.match(html, /Todavía no tienes proyectos/);
  assert.doesNotMatch(html, /client\/max|Acta|Otro ticket|\/portal\/(services|tickets|documents|inventory)/);
});

test("las metas distinguen un vacío real, una carga y una lectura fallida", () => {
  for (const [role, source, metric] of [
    ["client", "getProjectDocs", "client/max"], ["collaborator", "getProjectTasks", "work/max"],
  ]) {
    const empty = render(role, { data: { [source]: [] } }).html;
    assert.ok(empty.includes(metric + "/0"));
    const loading = render(role, { pending: [source] }).html;
    assert.match(loading, /Cargando/);
    assert.ok(loading.includes(metric + "/sin dato"));
    const failure = render(role, { failed: [source] }).html;
    assert.match(failure, /role="alert".*Reintentar/);
    assert.ok(failure.includes(metric + "/sin dato"));
    assert.doesNotMatch(failure, /Revisar Acta|Preparar|No tienes respuestas pendientes/);
    assert.match(failure, role === "client" ? /Otro ticket/ : /Urgente/);
  }
});

test("el aliado distingue lo propio y lo compartido sin consultar fichas ni datos privados", () => {
  const { html, enabled } = render("partner", { data: { getAllianceProjects: [
    { id: 1, name: "Taller", assignments_count: 2, own_deliveries_count: 3,
      shared_deliveries_count: 1, settlements: [{ concept: "Privado" }] },
    { id: 2, name: "Puente", assignments_count: 1, own_deliveries_count: 0, shared_deliveries_count: 4 },
  ] } });
  assert.deepEqual(enabled, ["getMisMenus", "getAllianceProjects"]);
  assert.match(html, /partner\/min\/1/);
  assert.match(html, /2 asignaciones/);
  assert.match(html, /Propias <b>3<\/b>/);
  assert.match(html, /Compartidas por otros <b>4<\/b>/);
  assert.match(html, /href="\/portal\/projects\/2"/);
  assert.doesNotMatch(html, /Privado|Pagos|tickets|Equipo/);
});

test("el aliado conserva el enlace si faltan conteos, y pierde los datos al fallar la revalidación", () => {
  const data = { getAllianceProjects: [{ id: 1, name: "Taller" }] };
  const { html } = render("partner", { data });
  assert.match(html, /partner\/min\/sin dato/);
  assert.match(html, /href="\/portal\/projects\/1".*Conteo de entregas no disponible/);
  const failed = render("partner", { data, failed: ["getAllianceProjects"] }).html;
  assert.match(failed, /Reintentar/);
  assert.doesNotMatch(failed, /Taller|partner\/min\/0/);
});

test("sin visibilidad, con rol distinto o al fallar el menú no se montan las consultas de portal", () => {
  for (const [role, options] of [
    ["client", { menuRole: "partner" }], ["client", { blocked: ["/portal"] }], ["partner", { visible: [] }],
    ["partner", { path: "home", visible: routes.client }], ["client", { path: "projects", visible: ["/portal"] }],
    ["partner", { failed: ["getMisMenus"] }], ["client", { pending: ["getMisMenus"] }],
  ]) {
    const { html, enabled } = render(role, options);
    assert.deepEqual(enabled, ["getMisMenus"]);
    assert.doesNotMatch(html, /href=|<output/);
  }
});
