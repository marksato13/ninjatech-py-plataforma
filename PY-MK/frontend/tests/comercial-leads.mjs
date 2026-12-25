import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const base = "app/(admin)/dashboard/leads/";

function load(file, fixtures = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

const fixtures = {
  "@/lib/modo": load("lib/modo.ts"),
  "@/lib/api": {},
  "@/lib/alerts": {},
  "@/lib/session-expired": {},
  "@/lib/query-keys": { QK: { misLineas: () => ["lines"], leads: () => ["leads"] } },
  "@/components/ui/button": load("components/ui/button.tsx"),
  "@/components/ui/modal": load("components/ui/modal.tsx"),
  "@/components/ui/date-label": load("components/ui/date-label.tsx"),
  "@/components/ui/skeleton": load("components/ui/skeleton.tsx"),
  "@/components/dashboard/chip-linea": { AvisoModo: () => null },
  "next/link": ({ href, children }) => React.createElement("a", { href }, children),
  "./leads.module.css": {},
};
fixtures["@/lib/dashboard-filters"] = load("lib/dashboard-filters.ts", { ...fixtures, "@/lib/lineas": {} });
fixtures["./pipeline"] = load(base + "pipeline.ts", fixtures);
const { pipeline, stageOf, canConvert } = fixtures["./pipeline"];
const now = Date.parse("2026-12-14T18:00:00Z");
const lead = {
  id: 1, status: "NEW", contact_name: "José Vega", email: "jose@example.test",
  company_name: "Diseño", interest_area: "Integración", created_at: "2026-12-07T18:00:00", line_id: 1,
};
const won = { ...lead, id: 2, status: "CLOSED_WON", contact_name: "Luisa Luna", created_at: "2026-11-14T18:00:00Z" };
const linked = { ...won, id: 3, converted_client_id: 9 };
const closed = { ...lead, id: 4, status: "CLOSED", contact_name: "Cierre anterior" };
const sec = { ...lead, id: 5, line_id: 2, contact_name: "Equipo Sec" };
const leads = [lead, won, linked, closed, sec];

function render({ write = false, role = "admin", clients = "none", detail, status = "", mode = "todo", failed } = {}) {
  const access = {
    viewer: { id: 17, role },
    canWrite: key => key === "leads" ? write : key === "clients" && clients === "write",
    canRead: key => key === "leads" || (key === "clients" && clients !== "none"),
  };
  const scope = {
    ...fixtures,
    "@/components/commercial/access": { useCommercialAccess: () => access },
    "@/lib/hooks/use-dashboard-list": { useDashboardList: () => ({ mode, status }) },
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey: [key] }) => ({
        isSuccess: failed !== key, isError: failed === key, dataUpdatedAt: now,
        data: key === "leads" ? leads : [{ id: 1, family: "dev" }, { id: 2, family: "sec" }],
      }),
    },
  };
  scope["./lead-detail"] = load(base + "lead-detail.tsx", scope);
  const component = detail ? scope["./lead-detail"].LeadDetail : load(base + "page.tsx", scope).default;
  return renderToStaticMarkup(React.createElement(component, { lead: detail, onClose() {} }));
}

test("La búsqueda tolera tildes y combina origen y antigüedad desde el registro en UTC", () => {
  const rows = [lead, { ...won, status: "NEW", source: "website:feria" }, { ...linked, created_at: null }];
  assert.equal(pipeline(rows, " disenO ", 7, now).total, 2);
  assert.equal(pipeline(rows, "integracion", 30, now).total, 1);
  assert.equal(pipeline(rows, "feria", 0, now).total, 1);
  assert.equal(pipeline(rows, "jose vega", 7, now - 1).total, 0);
  assert.deepEqual(pipeline(rows, "", 0, now).groups.get("NEW").map(row => row.days), [30, 7]);
  assert.equal(pipeline(rows, "", 0, now).groups.get("CLOSED_WON")[0].days, null);
});

test("El cierre histórico no entra a Nuevos ni a conversión. Las etapas terminales no se arrastran", () => {
  const funnel = pipeline(leads, "", 0, now);
  assert.equal(funnel.total, 5);
  assert.equal(funnel.open, 2);
  assert.equal(funnel.won, 2);
  assert.equal(funnel.pending, 1);
  for (const row of [closed, won, linked, { status: "CLOSED_LOST" }]) assert.deepEqual(stageOf(row).moves, []);
  assert.deepEqual(stageOf(lead).moves, ["CONTACTED"]);
  assert.equal(canConvert(won), true);
  for (const row of [closed, linked, lead]) assert.equal(canConvert(row), false);
});

test("Solo lectura mantiene la ficha consultable sin altas, movimiento, edición, conversión ni eliminación", () => {
  const html = render();
  assert.match(html, /José Vega/);
  assert.doesNotMatch(html, /Nuevo posible cliente|Mover a|draggable="true"/);
  const detail = render({ detail: won, clients: "write" });
  assert.match(detail, /Luisa Luna/);
  assert.doesNotMatch(detail, /<input|<textarea|<select|Guardar cambios|Convertir a cliente|Eliminar/);
});

test("Escribir oportunidades no otorga acceso a Clientes. Solo el superadmin puede eliminar", () => {
  const edit = { write: true };
  const html = render(edit);
  assert.match(html, /Nuevo posible cliente/);
  assert.match(html, /Mover a Diseño a Contactados/);
  assert.equal(html.match(/draggable="true"/g).length, 2);
  assert.doesNotMatch(render({ ...edit, detail: won }), /Convertir a cliente|Eliminar/);
  assert.doesNotMatch(render({ ...edit, detail: linked }), /dashboard\/clients/);
  assert.doesNotMatch(render({ ...edit, clients: "read", detail: won }), /Convertir a cliente/);
  assert.match(render({ ...edit, clients: "write", detail: won }), /Convertir a cliente/);
  assert.match(render({ ...edit, role: "super_admin", detail: lead }), /Eliminar/);
});

test("La conversión previa ofrece ir al cliente solo con lectura de Clientes. Nunca se duplica", () => {
  assert.match(render({ detail: linked, clients: "read" }), /href="\/dashboard\/clients\/9"/);
  assert.doesNotMatch(render({ write: true, detail: linked, clients: "write" }), /Convertir a cliente/);
});

test("La línea y las abiertas de Inicio acotan las fichas visibles", () => {
  const html = render({ mode: "dev", status: "open" });
  assert.match(html, /José Vega/);
  assert.match(html, /1 de 4 oportunidades/);
  assert.doesNotMatch(html, /Equipo Sec|Cierre anterior|Luisa Luna/);
  assert.match(render({ mode: "sec", status: "NEW" }), /Equipo Sec/);
});

test("Un fallo de la lista o de la línea activa evita mostrar datos antiguos y permite reintentar", () => {
  for (const failed of ["leads", "lines"]) {
    const html = render({ failed, mode: "dev", write: true });
    assert.match(html, /Reintentar/);
    assert.doesNotMatch(html, /José Vega|Nuevo posible cliente|0 oportunidades/);
  }
});
