import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function load(file, fixtures = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? require(name), exports);
  return exports;
}

const modes = load("lib/modo.ts");
const shared = {
  "@/lib/modo": modes,
  "@/lib/labels": load("lib/labels.ts"),
  "@/lib/lineas": load("lib/lineas.ts", { "@/lib/modo": modes }),
  "@/lib/api": {},
  "@/lib/capsulas": { capsulaActiva: () => false, rutaDisponible: () => true },
  "@/lib/hooks/use-pending-approvals": { TRAINING_PATH: "/dashboard/formacion" },
  "@/lib/query-keys": { QK: new Proxy({}, { get: (_, name) => (...args) => [name, ...args] }) },
  "next/link": ({ href, children }) => React.createElement("a", { href }, children),
  "./inicio.module.css": {},
  "./vista-linea.module.css": {},
};
shared["@/lib/dashboard-filters"] = load("lib/dashboard-filters.ts", shared);
const base = "components/dashboard/";
for (const file of ["gestion.ts", "formato.ts", "embudo.tsx", "atencion.tsx", "actividad.tsx", "panorama.tsx", "primeros-pasos.tsx", "vista-linea.tsx"]) {
  const loaded = load(`${base}inicio/${file}`, shared);
  const name = file.split(".")[0];
  shared[`./${name}`] = loaded;
  shared[`./inicio/${name}`] = loaded;
}
const { managementAccess, deliveryDates, todayInLima } = shared["./gestion"];
const { weeklyLeads } = shared["./panorama"];

const all = [
  "services", "leads", "clients", "projects", "support-tickets", "security-reviews", "work-windows",
  "despliegues", "vulnerabilities", "risks", "audit", "settings", "collaborators",
];

function render({
  role = "admin", families = ["sec", "dev"], paths = all, blocked = [], denied = [], mode = "todo",
  rows = {}, pending = [], errors = [],
} = {}) {
  const calls = [];
  const staff = ["/dashboard", ...paths.map((p) => `/dashboard/${p}`)];
  const menus = Object.fromEntries(staff.map((path) => [path, denied.includes(path) ? "none" : "read"]));
  const data = {
    navMe: { role, staff, families, blocked }, myAccess: { role, menus },
    deployments: { deployments: [] }, ...rows,
  };
  function useQuery({ queryKey, enabled = true }) {
    const [name] = queryKey;
    if (enabled) calls.push(name);
    const isError = errors.includes(name);
    const isSuccess = !isError && !pending.includes(name);
    // Simula datos de caché aun con la consulta deshabilitada o fallida.
    return { data: pending.includes(name) ? undefined : data[name] ?? [], isSuccess, isError };
  }
  const fixtures = {
    ...shared,
    "@/lib/modo": { ...modes, useModo: () => mode },
    "@tanstack/react-query": { useQuery },
    "./inicio/goal": {
      Goal: ({ metric, value }) => React.createElement("output", { "data-metric": metric }, value ?? "Sin lectura"),
    },
    "./inicio/inicio.module.css": {},
  };
  fixtures["./inicio/use-management"] = load(`${base}inicio/use-management.ts`, fixtures);
  const { DashboardShell } = load(`${base}dashboard-shell.tsx`, fixtures);
  const html = renderToStaticMarkup(React.createElement(DashboardShell, { viewer: { id: 3, role } }));
  return { html, calls };
}

test("Inicio no habilita consultas de negocio hasta confirmar menú y accesos", () => {
  for (const options of [
    { pending: ["navMe"] }, { pending: ["myAccess"] }, { errors: ["myAccess"] },
    { rows: { myAccess: { role: "collaborator", menus: {} } } }, { blocked: ["/dashboard"] },
  ]) {
    const { calls, html } = render(options);
    assert.deepEqual(calls, ["navMe", "myAccess"]);
    assert.doesNotMatch(html, /data-metric|Ver datos|Vista de gestión/);
  }
});

test("Inicio con solo Formación muestra sus avisos sin activar consultas ni indicadores de otros módulos", () => {
  const options = {
    paths: ["formacion"],
    rows: {
      alerts: [
        { type: "certification_expiring", entity_id: 17, entity_type: "user_certification", line_id: null,
          severity: "warning", message: "Redes vence en 10 días.", created_at: "2026-12-14T05:00:00Z" },
        { type: "order_unassigned", entity_id: 8, entity_type: "work_order", message: "Orden ajena", line_id: 9 },
      ],
      projects: [{ id: 9, name: "Proyecto ajeno", status: "active", end_date: "2025-01-01" }],
    },
  };
  for (const role of ["admin", "super_admin"]) {
    for (const mode of ["todo", "sec", "dev"]) {
      const { html, calls } = render({ ...options, role, mode });
      assert.deepEqual(calls, role === "admin" ? ["navMe", "myAccess"] : ["navMe"]);
      assert.match(html, /href="\/dashboard\/formacion\?tab=equipo"/);
      assert.match(html, /Redes vence en 10 días/);
      assert.doesNotMatch(html, /Indicadores de la vista|data-metric|Ver datos|Orden ajena|Proyecto ajeno|Aún no tienes módulos/);
    }
  }
  for (const revoked of [{ blocked: ["/dashboard/formacion"] }, { denied: ["/dashboard/formacion"] }]) {
    const { html } = render({ ...options, ...revoked });
    assert.doesNotMatch(html, /Redes vence|formacion|Vista de gestión/);
  }
  assert.doesNotMatch(render({ ...options, paths: ["formacion", "leads"] }).html, /value="operations"/);
});

test("Dirección combina ambas líneas, abre indicadores filtrados y limita la bitácora al super admin", () => {
  const { html, calls } = render({ role: "super_admin", rows: {
    tickets: [
      { id: 1, title: "Urgente", status: "pending", priority: "critical" },
      { id: 2, title: "Resuelto", status: "resolved", priority: "critical" },
    ],
  } });
  assert.ok(calls.includes("auditLogs"));
  // La línea se elige en la barra superior: aquí solo quedan las tres áreas.
  assert.deepEqual([...html.matchAll(/type="radio"[^>]*value="([^"]*)"/g)].map((m) => m[1]), ["direction", "sales", "operations"]);
  assert.doesNotMatch(html, /Accesos de Comercial/);
  assert.match(html, /data-linea="sec"/);
  assert.match(html, /data-linea="dev"/);
  assert.match(html, /data-metric="direction">1/);
  assert.match(html, /projects\?status=ongoing&amp;line=dev/);
  assert.match(html, /clients\?status=active/);
  assert.match(html, /support-tickets\?status=unresolved&amp;ticket=1/);
  assert.doesNotMatch(html, /Resuelto/);
  assert.match(html, /Ver datos/);
  assert.match(html, /scope="row">Crítica<\/th><td>1/);
  assert.ok(!render().calls.includes("auditLogs"));
});

test("Una familia Dev en Todo filtra por línea explícita y excluye Sec, Comercial y auditoría", () => {
  const { calls, html } = render({ families: ["dev"], rows: {
    misLineas: [{ id: 2, family: "dev" }, { id: 3, family: "sec" }],
    projects: [{ id: 87, client_id: 5, line_id: 2, line_family: "dev", status: "active" }],
    tickets: [
      { id: 1, title: "No corresponde", client_id: 5, status: "open", line_id: 3, priority: "high" },
      { id: 2, title: "Sí corresponde", client_id: 5, status: "open", line_id: 2, priority: "low" },
    ],
  } });
  assert.match(html, /data-metric="dev">1/);
  assert.match(html, /Sí corresponde/);
  assert.match(html, /status=unresolved&amp;line=dev&amp;ticket=2/);
  assert.doesNotMatch(html, /Ninja Sec|No corresponde|Dirección/);
  for (const absent of ["leads", "serviceRequests", "reviews", "risks", "workWindows", "auditLogs"])
    assert.ok(!calls.includes(absent), absent);
});

test("Una familia Sec usa el riesgo residual y cuenta solo las ventanas de sus proyectos", () => {
  const { calls, html } = render({ families: ["sec"], rows: {
    projects: [
      { id: 1, line_id: 2, line_family: "dev", status: "active" },
      { id: 2, line_id: 3, line_family: "sec", status: "active" },
    ],
    risks: [
      { title: "Pendiente real", status: "open", inherent_score: 12 },
      { title: "Mitigado", status: "open", residual_score: 6, inherent_score: 24 },
      { title: "Cerrado", status: "closed", inherent_score: 20 },
    ],
    workWindows: [{ project_id: 2, status: "requested" }, { project_id: 1, status: "requested" }],
  } });
  assert.match(html, /data-metric="sec">1/);
  assert.match(html, /Pendiente real/);
  assert.match(html, /Ventanas por aprobar<\/span><strong>1/);
  assert.doesNotMatch(html, /Mitigado|Cerrado|Ninja Dev/);
  assert.ok(!calls.includes("deployments"));
});

test("El menú oculto, el bloqueo y el nivel none descartan también sus datos de caché", () => {
  const { calls, html } = render({
    paths: ["leads", "clients", "projects", "support-tickets", "risks"],
    denied: ["/dashboard/support-tickets", "/dashboard/risks"],
    blocked: ["/dashboard/projects"],
    rows: {
      tickets: [{ title: "Fuera de alcance", status: "open" }],
      serviceRequests: [{ requester_name: "Fuera de alcance", status: "NEW" }],
      risks: [{ title: "Fuera de alcance", status: "open", inherent_score: 18 }],
    },
  });
  assert.deepEqual(calls, ["navMe", "myAccess", "leads", "clients"]);
  assert.doesNotMatch(html, /Fuera de alcance|data-metric|Proyectos|Tickets|Ninja Sec|Ninja Dev/);
});

test("Comercial suma las entradas nuevas y no presenta una meta cumplida cuando una fuente falla", () => {
  const options = {
    paths: ["services", "leads"],
    rows: {
      leads: [{ status: "NEW", contact_name: "Contacto" }, { status: "CLOSED_WON" }],
      serviceRequests: [{ status: "NEW", requester_name: "Solicitud" }],
    },
  };
  assert.match(render(options).html, /data-metric="sales">2/);
  const { html } = render({ ...options, errors: ["leads"] });
  assert.match(html, /data-metric="sales">Sin lectura/);
  assert.match(html, /No se pudo completar la lista/);
  assert.doesNotMatch(html, /Contactar a Contacto|No hay pendientes/);
});

test("Operaciones respeta el modo y no presenta tickets mientras falte clasificar las líneas", () => {
  const { html, calls } = render({ mode: "sec", pending: ["misLineas"], rows: {
    tickets: [{ id: 4, title: "No clasificado", status: "open", line_id: 1 }],
  } });
  assert.match(html, /data-metric="operations">0/);
  assert.match(html, /Cargando pendientes/);
  assert.doesNotMatch(html, /No clasificado|Ninja Dev|No hay tickets abiertos/);
  assert.ok(!calls.includes("deployments"));
});

test("La semana termina el domingo de Lima y los vencidos se separan de las próximas entregas", () => {
  const sunday = todayInLima(new Date("2026-12-14T04:59:00Z"));
  const monday = todayInLima(new Date("2026-12-14T05:00:00Z"));
  assert.equal(monday - sunday, 1);
  const entries = ["2026-12-12", "2026-12-13", "2026-12-14", "2027-01-13"].map((end_date) => ({ end_date, status: "active" }));
  const dates = deliveryDates([...entries, { end_date: "2026-12-13", status: "completed" }], sunday);
  assert.deepEqual([dates.overdue.length, dates.week.length, dates.later.length], [1, 1, 1]);
  const weeks = weeklyLeads([{ created_at: "2026-12-14T04:59:00Z" }, { created_at: "2026-12-14T05:00:00Z" }], monday);
  const withoutZone = weeklyLeads([{ created_at: "2026-12-14T04:59:00" }], monday);
  assert.deepEqual(withoutZone.slice(-2).map((week) => week.value), [1, 0]);
  assert.equal(weeks.length, 12);
  assert.deepEqual(weeks.slice(-2).map((week) => week.value), [1, 1]);
});

test("Los perfiles que no administran el panel nunca reciben vistas de gestión", () => {
  for (const role of ["client", "partner", "collaborator"]) {
    const menus = { role, staff: ["/dashboard", "/dashboard/leads"], blocked: [], families: ["sec", "dev"] };
    assert.deepEqual(managementAccess(role, menus, () => "write", "todo").views, []);
  }
});

test("Un solo módulo Comercial abre su acceso sin consultar los demás", () => {
  for (const [section, label] of [
    ["work-requests", "Solicitudes y cotizaciones"], ["ideas", "Ideas de proyecto"], ["soluciones", "Soluciones"],
  ]) {
    for (const mode of ["todo", "dev", "sec"]) {
      const { html, calls } = render({ paths: [section], mode });
      assert.deepEqual(calls, ["navMe", "myAccess"]);
      assert.match(html, /aria-label="Accesos de Comercial"/);
      assert.ok(html.includes(`href="/dashboard/${section}">${label}`));
      assert.doesNotMatch(html, /Indicadores de la vista|Aún no tienes módulos|data-metric/);
    }
  }
});

test("Comercial excluye accesos bloqueados y distingue la bandeja de servicios de las cotizaciones", () => {
  const { html, calls } = render({
    paths: ["services", "leads", "clients", "ideas", "work-requests", "soluciones"],
    blocked: ["/dashboard/ideas"], denied: ["/dashboard/soluciones"], mode: "dev",
    rows: {
      misLineas: [{ id: 5, family: "dev" }, { id: 8, family: "sec" }],
      serviceRequests: [
        { id: 32, line_id: 5, requester_name: "Mar", status: "NEW" },
        { id: 33, line_id: 8, requester_name: "Otra línea", status: "NEW" },
      ],
      leads: [{ id: 40, line_id: 5, contact_name: "Lía", status: "NEW" }],
    },
  });
  assert.match(html, /Solicitudes de servicio/);
  assert.match(html, /Revisar la solicitud de servicio de Mar/);
  assert.match(html, /services\?status=all&amp;request=32/);
  assert.match(html, /leads\?status=NEW/);
  assert.match(html, /clients\?status=active/);
  assert.doesNotMatch(html, /dashboard\/ideas|dashboard\/soluciones|Otra línea|request=33/);
  assert.ok(!calls.includes("workRequests") && !calls.includes("quotes"));
  const denied = render({ paths: ["work-requests"], denied: ["/dashboard/work-requests"] });
  assert.doesNotMatch(denied.html, /Accesos de Comercial|value="sales"/);
  assert.deepEqual(denied.calls, ["navMe", "myAccess"]);
});
