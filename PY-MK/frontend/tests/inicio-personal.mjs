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
    getMe: viewer, getMyServices: [], getAlerts: [],
    getMiAcceso: { role, menus: Object.fromEntries(routes.collaborator.map(route => [route, "read"])) },
    getMisMenus: { role: menuRole, portal: visible, staff: visible, blocked },
    getProjectDocs: [doc], getProjects: [], getDevices: [], getAllianceProjects: [],
    getProjectTasks: tasks, getSupportTickets: tickets, getWorkOrders: [], getSecurityReviews: [],
    getQuotes: [], getWorkWindows: [], getAcceptanceCases: { can_decide: true, cases: [] }, ...data,
  };
  function useQuery(options) {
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
  }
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
    "@/components/portal/etiquetas": { hace: () => "ayer", fecha: () => "lunes",
      fechaHora: iso => `hora ${iso}`, diaSinHora: dia => `día ${dia}` },
    "@/components/portal/portal.module.css": {}, "./personal.module.css": {},
    "next/link": ({ href, children }) => React.createElement("a", { href }, children),
    "@tanstack/react-query": { useQuery, useQueries: ({ queries }) => queries.map(useQuery) },
  };
  fixtures["@/lib/dashboard-filters"] = load("lib/dashboard-filters.ts", { "@/lib/lineas": {}, "@/lib/modo": {} });
  fixtures["./gestion"] = load(`${folder}/gestion.ts`, fixtures);
  fixtures["@/lib/query-keys"] = load("lib/query-keys.ts", fixtures);
  fixtures["@/components/dashboard/inicio/personal-chart"] = fixtures["./personal-chart"] =
    load(`${folder}/personal-chart.tsx`, fixtures);
  fixtures["@/components/servicios/mis-servicios"] = load("components/servicios/mis-servicios.tsx", fixtures);
  fixtures["@/components/dashboard/inicio/personal-portal"] = load(`${folder}/personal-portal.tsx`, fixtures);
  fixtures["@/components/ordenes/etiquetas"] = load("components/ordenes/etiquetas.ts", fixtures);
  fixtures["@/components/dashboard/inicio/pendientes-cliente"] = load(`${folder}/pendientes-cliente.tsx`, fixtures);
  fixtures["./mi-dia"] = load(`${folder}/mi-dia.tsx`, fixtures);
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
  assert.deepEqual(enabled, ["getMe", "getMisMenus", "getMiAcceso", "getWorkOrders", "getMyServices"]);
  assert.match(html, /No tienes órdenes activas/);
  assert.doesNotMatch(html, /work\/max|Tickets|Tareas|Revisar|Urgente/);
});

test("el nivel individual prevalece aunque el menú del colaborador siga visible", () => {
  const { html, enabled } = render("collaborator", { data: {
    getMiAcceso: { role: "collaborator", menus: { [tasksRoute]: "none", [ticketsRoute]: "write" } },
  } });
  assert.deepEqual(enabled, ["getMe", "getMisMenus", "getMiAcceso", "getSupportTickets", "getMyServices"]);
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
  assert.deepEqual(enabled, ["getMisMenus", "getAllianceProjects", "getMyServices"]);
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

const work = [...routes.client, "/portal/work-orders", "/portal/work-windows"];
const quote = { id: 31, number: "COT-031", status: "sent", valid_until: "2099-01-10" };
const order = { id: 41, number: "OT-041", status: "completed", title: "Cambio de switch", completed_at: "2026-12-20T15:00:00" };
const windowItem = { id: 51, title: "Corte de energía", status: "requested", starts_at: "2099-01-05T03:00:00" };
const project = { id: 61, name: "Red de sede", status: "active" };
const pendingCases = { can_decide: true, cases: [{ status: "pendiente" }, { status: "pendiente" }, { status: "observado" }] };
const everything = {
  getQuotes: [quote, { ...quote, id: 32, number: "COT-BORRADOR", status: "draft" },
    { ...quote, id: 33, number: "COT-VENCIDA", valid_until: "2000-01-01" },
    { ...quote, id: 34, number: "COT-APROBADA", status: "approved" }],
  getWorkOrders: [order, { ...order, id: 42, number: "OT-EN-CURSO", status: "in_progress" },
    { ...order, id: 43, number: "OT-ACEPTADA", status: "accepted" }],
  getWorkWindows: [windowItem, { ...windowItem, id: 52, title: "Ventana pasada", starts_at: "2000-01-01T00:00:00" },
    { ...windowItem, id: 53, title: "Ventana aprobada", status: "approved" }],
  getProjects: [project],
  getAcceptanceCases: pendingCases,
};

test("el inicio del cliente pone primero lo que espera su respuesta y cada aviso abre su acción", () => {
  const { html, enabled } = render("client", { visible: work, data: everything });
  for (const name of ["getQuotes", "getWorkOrders", "getWorkWindows", "getAcceptanceCases"]) assert.ok(enabled.includes(name));
  const links = [
    ['/portal/quotes/31"', "Responder la cotización COT-031"],
    ['/portal/work-windows"', "Autorizar la ventana de trabajo «Corte de energía»"],
    ['/portal/work-orders/41"', "Dar tu conformidad a la orden OT-041"],
    ['/portal/projects/61#pruebas-aceptacion"', "Probar 2 casos de aceptación"],
    ['/portal/documents"', "Revisar Acta"],
    ['/portal/tickets"', "Responder el ticket #8"],
  ];
  let last = -1;
  for (const [href, text] of links) {
    const at = html.indexOf(`href="${href}><svg`);
    assert.ok(at > last, `${text} debe ir en su orden y con su enlace`);
    assert.ok(html.indexOf(text, at) > at, text);
    last = at;
  }
  // Lo pendiente va antes que el avance y el resumen.
  assert.ok(html.indexOf("Pendiente de tu lado") < html.indexOf("Avance de tus proyectos"));
  assert.ok(html.indexOf("Avance de tus proyectos") < html.indexOf("Resumen de tu cuenta"));
  assert.match(html, /Vigente hasta el día 2099-01-10/);
  assert.match(html, /Empieza el hora 2099-01-05T03:00:00, hora de Lima/);
  assert.doesNotMatch(html, /COT-BORRADOR|COT-VENCIDA|COT-APROBADA|OT-EN-CURSO|OT-ACEPTADA|Ventana pasada|Ventana aprobada/);
  assert.doesNotMatch(html, /No tienes respuestas pendientes/);
});

test("al responder, el aviso desaparece y sin pendientes queda el avance de los proyectos", () => {
  const answered = {
    getQuotes: [{ ...quote, status: "approved" }], getWorkOrders: [{ ...order, status: "accepted" }],
    getWorkWindows: [{ ...windowItem, status: "approved" }], getProjects: [project],
    getAcceptanceCases: { can_decide: true, cases: [{ status: "aprobado" }, { status: "observado" }] },
    getProjectDocs: [{ ...doc, client_decision: "approved" }], getSupportTickets: [],
  };
  const { html } = render("client", { visible: work, data: answered });
  assert.match(html, /No tienes respuestas pendientes/);
  assert.match(html, /Avance de tus proyectos.*Red de sede/);
  assert.doesNotMatch(html, /Responder la cotización|Autorizar la ventana|Dar tu conformidad|Probar \d|Revisar Acta/);
  // El equipo no decide por el cliente: sin permiso de decidir, los casos pendientes no son suyos.
  const team = render("client", { visible: work, data: { ...answered, getAcceptanceCases: { ...pendingCases, can_decide: false } } });
  assert.doesNotMatch(team.html, /Probar \d/);
});

test("un fallo parcial se avisa con reintento y nunca se muestra como cero ni como al día", () => {
  for (const source of ["getQuotes", "getWorkOrders", "getWorkWindows", "getAcceptanceCases"]) {
    const { html } = render("client", { visible: work, data: everything, failed: [source] });
    assert.match(html, /Pendiente de tu lado.*role="alert">No se pudo cargar .*Reintentar/, source);
    assert.doesNotMatch(html, /No tienes respuestas pendientes/, source);
    // Lo que sí se leyó sigue a la vista.
    assert.match(html, /Revisar Acta/, source);
    assert.match(html, /Responder el ticket #8/, source);
  }
  // Aunque lo leído no tenga nada pendiente, una fuente caída impide decir que está al día.
  const quiet = { getProjects: [], getProjectDocs: [], getSupportTickets: [] };
  for (const source of ["getQuotes", "getWorkWindows"]) {
    const { html } = render("client", { visible: work, data: quiet, failed: [source] });
    assert.match(html, /Reintentar/, source);
    assert.doesNotMatch(html, /No tienes respuestas pendientes/, source);
  }
  assert.match(render("client", { visible: work, data: quiet }).html, /No tienes respuestas pendientes/);
  const loading = render("client", { visible: work, data: everything, pending: ["getWorkWindows"] }).html;
  assert.match(loading, /Cargando lo que espera tu respuesta/);
  assert.doesNotMatch(loading, /No tienes respuestas pendientes|Autorizar la ventana/);
});

test("sin el menú de trabajos ni de ventanas no se consultan cotizaciones, órdenes ni ventanas", () => {
  const { html, enabled } = render("client", { data: everything });
  for (const name of ["getQuotes", "getWorkOrders", "getWorkWindows"]) assert.ok(!enabled.includes(name), name);
  assert.doesNotMatch(html, /COT-031|OT-041|Corte de energía/);
});

// D-32 · Mi día del colaborador.
const reviewsRoute = "/dashboard/security-reviews";
const instante = (dias) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 19);
const conRevisiones = (data = {}) => {
  const visible = [...routes.collaborator, reviewsRoute];
  return render("collaborator", { visible, data: {
    getMiAcceso: { role: "collaborator", menus: Object.fromEntries(visible.map(route => [route, "read"])) }, ...data,
  } });
};

test("Mi día reúne lo propio por vencimiento: lo vencido primero y nada de otras personas", () => {
  const { html, enabled } = conRevisiones({
    getWorkOrders: [
      { id: 31, number: "OT-31", title: "Cambiar router", status: "assigned", assigned_to: 11, scheduled_for: instante(-2) },
      { id: 32, number: "OT-32", title: "Visita hoy", status: "in_progress", assigned_to: 11, scheduled_for: instante(0) },
      { id: 33, number: "OT-33", title: "De otra persona", status: "assigned", assigned_to: 20, scheduled_for: instante(-3) },
      { id: 34, number: "OT-34", title: "Ya cerrada", status: "closed", assigned_to: 11, scheduled_for: instante(-3) },
    ],
    getSecurityReviews: [
      { id: 41, status: "scheduled", reviewer_user_id: 11, scheduled_at: instante(3) },
      { id: 42, status: "scheduled", reviewer_user_id: 20, scheduled_at: instante(-1) },
      { id: 43, status: "closed", reviewer_user_id: 11, scheduled_at: instante(-1) },
    ],
  });
  assert.ok(enabled.includes("getSecurityReviews"));
  const orden = ["Vencido", "OT-31: Cambiar router", "Para hoy", "OT-32: Visita hoy", "Próximo", "Revisión #41", "Sin fecha", "Urgente"]
    .map(texto => html.indexOf(texto));
  assert.ok(orden.every(i => i >= 0), html);
  assert.deepEqual([...orden].sort((a, b) => a - b), orden);
  assert.match(html, /mis-ordenes#orden-31/);
  assert.match(html, /security-reviews\/41/);
  assert.doesNotMatch(html, /De otra persona|Ya cerrada|Revisión #42|Revisión #43/);
});

test("Mi día sin el menú de revisiones no las consulta", () => {
  const { enabled } = render("collaborator");
  assert.ok(!enabled.includes("getSecurityReviews"));
});

test("Mi día con demasiado muestra lo urgente y enlaza al resto por módulo", () => {
  const muchas = Array.from({ length: 10 }, (_, i) => ({
    id: 100 + i, number: `OT-${100 + i}`, title: `Visita ${i}`, status: "assigned", assigned_to: 11, scheduled_for: instante(-1),
  }));
  const { html } = render("collaborator", { data: { getWorkOrders: muchas } });
  assert.equal((html.match(/mis-ordenes#orden-/g) ?? []).length, 8);
  assert.match(html, /Hay más:/);
  assert.match(html, /href="\/dashboard\/mis-ordenes">2 en Mis órdenes/);
  assert.match(html, /href="\/dashboard\/mis-tareas">2 en Mis tareas/);
  assert.match(html, /href="\/dashboard\/support-tickets">1 en Tickets/);
});

test("el día de Lima decide vencido, hoy y próximo", () => {
  const { diaDeLimaDe, grupoDe } = load(`${folder}/mi-dia.tsx`, {
    "next/link": () => null, "./personal.module.css": {},
  });
  // 03:00 UTC del 28 todavía es el 27 en Lima; 05:00 UTC ya es el 28.
  assert.equal(diaDeLimaDe("2026-12-28T03:00:00"), "2026-12-27");
  assert.equal(diaDeLimaDe("2026-12-28T05:00:00"), "2026-12-28");
  assert.equal(diaDeLimaDe("2026-12-28T04:59:59Z"), "2026-12-27");
  assert.equal(diaDeLimaDe(null), null);
  assert.equal(grupoDe("2026-12-27", "2026-12-28"), "vencido");
  assert.equal(grupoDe("2026-12-28", "2026-12-28"), "hoy");
  assert.equal(grupoDe("2026-12-29", "2026-12-28"), "proximo");
  assert.equal(grupoDe(null, "2026-12-28"), "sin-fecha");
});

test("Los servicios vinculados solo aparecen con acceso vigente y datos propios", () => {
  const data = { getMyServices: [{ id: 4, title: "Acompañamiento cloud",
    requirements: [{ name: "Redes", minimum_level: 4, approved_level: 3 }] }] };
  for (const role of ["collaborator", "partner"]) {
    const { html } = render(role, { data });
    assert.match(html, /Acompañamiento cloud/);
    assert.match(html, /0 de 1 requisitos cumplidos/);
    assert.doesNotMatch(render(role, { data, failed: ["getMyServices"] }).html, /Acompañamiento cloud/);
  }
  assert.doesNotMatch(render("client", { data, path: "projects" }).html, /Acompañamiento cloud/);
  assert.doesNotMatch(render("collaborator", { data, blocked: ["/dashboard/services"] }).html, /Acompañamiento cloud/);
});

test("El aliado con ficha personal y sin contrato no consulta proyectos ni metas", () => {
  const getMisMenus = { role: "partner", blocked: [], portal: [], personal_services_only: true };
  const data = { getMisMenus, getMyServices: [{ id: 17, title: "Correo QA", requirements: [] }] };
  const result = render("partner", { data });
  assert.match(result.html, /Correo QA/);
  assert.deepEqual(result.enabled, ["getMisMenus", "getMyServices"]);
  for (const blocked of [["/portal"], ["/portal/projects"], ["/dashboard/services"]]) {
    const hidden = render("partner", { data: { ...data, getMisMenus: { ...getMisMenus, blocked } } });
    assert.deepEqual(hidden.enabled, ["getMisMenus"]);
    assert.doesNotMatch(hidden.html, /Correo QA/);
  }
});
