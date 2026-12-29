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
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

const session = load("lib/session-expired.ts", { "@/lib/auth": { clearSession() {} } });
const root = "app/(admin)/dashboard/";
const helpers = load(root + "work-requests/queue.ts");
const labels = load("components/ordenes/etiquetas.ts");
const formats = load("components/ninja-dev/etiquetas.ts");
const today = "2026-12-14";
const request = { id: 12, title: "Instalación", priority: "high", client_id: 1, status: "quoted" };
const quote = {
  id: 4, number: "COT-12-2", version: 2, request_id: 12, status: "sent",
  valid_until: today, total: "120.00", currency: "PEN", items: [], events: [],
};
const full = { quotes: "write", clients: "read", "work-orders": "write" };

function render({ role = "admin", modules = full, detail, rows, quotes = [quote], filter, pending, failure } = {}) {
  const calls = [];
  const path = detail ? "/dashboard/quotes/4" : "/dashboard/work-requests";
  const data = {
    me: { role },
    navMe: { role, staff: ["/dashboard/work-requests", "/dashboard/clients", "/dashboard/work-orders"], blocked: [] },
    myAccess: { role, modules, capabilities: [] },
    workRequests: rows ?? [request, { ...request, id: 13, title: "Nueva sede", status: "new" }],
    clients: [{ id: 1, company_name: "Cliente reservado" }],
    quotes, quote: detail,
  };
  const fixtures = {
    "next/link": ({ href, children }) => React.createElement("a", { href }, children),
    "next/navigation": {
      usePathname: () => path, useParams: () => ({ id: "4" }), useRouter: () => ({}),
      useSearchParams: () => new URLSearchParams(filter),
    },
    "@tanstack/react-query": {
      useQueryClient: () => ({}), useMutation: () => ({}),
      useQuery({ queryKey: [key], enabled = true }) {
        if (enabled) calls.push(key);
        const isPending = key === pending;
        const isError = key === failure;
        return { data: data[key], isSuccess: !isPending && !isError, isPending, isError };
      },
    },
    "@/lib/api": {}, "@/lib/alerts": {},
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, key) => () => [key] }) },
    "@/lib/hooks/use-lineas": { useLineas: () => ({ enModo: id => id !== 99, nombre: () => null }) },
    "@/components/dashboard/aviso-solo-lectura": {},
    "@/components/dashboard/chip-linea": { AvisoModo: () => null },
    "@/components/ninja-dev/etiquetas": formats,
    "@/components/ordenes/etiquetas": { ...labels, diaDeLima: days => days ? "2026-12-21" : today },
    "@/components/ordenes/editor-cotizacion": { EditorCotizacion: () => "Editar borrador", ReviewSummary: () => "Revisión interna" },
    "@/components/ordenes/form-solicitud": {},
    "@/components/ordenes/ordenes.module.css": {},
    "./review-policy": { ReviewSettings: () => "Topes de revisión" },
    "./queue.module.css": {}, "./queue": helpers, "../../work-requests/queue": helpers,
  };
  fixtures["@/components/ordenes/descargar-cotizacion"] = { DescargarCotizacion: () => "Descargar PDF" };
  fixtures["@/components/ordenes/piezas"] = load("components/ordenes/piezas.tsx", {
    "./etiquetas": labels, "./ordenes.module.css": {}, "@/components/ninja-dev/etiquetas": formats,
  });
  fixtures["@/components/ordenes/estado-detalle"] = load("components/ordenes/estado-detalle.tsx", {
    ...fixtures, "@/lib/session-expired": session,
  });
  const access = load("components/commercial/access.tsx", fixtures);
  fixtures["@/components/commercial/access"] = access;
  const Page = load(root + (detail ? "quotes/[id]/page.tsx" : "work-requests/page.tsx"), fixtures).default;
  const html = renderToStaticMarkup(React.createElement(access.CommercialGuard, null, React.createElement(Page)));
  return { html, calls };
}

test("La última versión decide el vencimiento a siete días, con hoy y el séptimo día incluidos", () => {
  const previous = { ...quote, id: 3, number: "COT-12-1", version: 1, status: "expired" };
  for (const [valid_until, expected] of [
    ["2026-12-13", "expired"], [today, "due"], ["2026-12-21", "due"], ["2026-12-22", undefined],
  ]) {
    const [row] = helpers.requestQueue([request], [previous, { ...quote, valid_until }], today, "2026-12-21");
    assert.equal(row.queue, expected);
    assert.deepEqual(row.versions.map(q => q.id), [4, 3]);
    for (const search of ["instalacion", "cot-12-1", "#12", "almacen"])
      assert.ok(helpers.matchesRequest(row, "Almacén", search));
    assert.ok(!helpers.matchesRequest(row, undefined, "almacen"));
  }
  const [row] = helpers.requestQueue([{ ...request, status: "discarded" }], [previous], today, "2026-12-21");
  assert.equal(row.queue, undefined);
});

test("El perfil comercial trabaja con las versiones de su línea y regresa a la solicitud exacta", () => {
  const rows = [request, { ...request, id: 14, line_id: 99, title: "Otra línea" }];
  const { html } = render({ rows, quotes: [quote, { ...quote, id: 3, version: 1, status: "superseded" }] });
  assert.match(html, /Nueva solicitud/);
  assert.match(html, /Cliente reservado/);
  assert.match(html, /Vence hoy/);
  assert.match(html, /Versiones anteriores/);
  assert.match(html, /href="\/dashboard\/quotes\/4"/);
  assert.doesNotMatch(html, /Otra línea/);
  assert.match(render({ detail: quote }).html, /href="\/dashboard\/work-requests\?request=12"/);
  assert.doesNotMatch(render({ filter: "request=12" }).html, /Nueva sede/);
});

test("El lector sin Clientes ni Órdenes no recibe sus enlaces, controles de edición ni nombres guardados", () => {
  const modules = { quotes: "read" };
  const approved = { ...quote, status: "approved", work_order_id: 96 };
  const { html, calls } = render({ modules, quotes: [approved] });
  assert.ok(!calls.includes("clients"));
  assert.doesNotMatch(html, /Cliente reservado|Pasar a revisión|Nueva solicitud|work-orders\/96/);
  for (const detail of [quote, approved, { ...quote, status: "draft" }]) {
    const result = render({ modules, detail }).html;
    assert.match(result, /Historial/);
    assert.doesNotMatch(result, /Editar borrador|Registrar aprobación|Registrar rechazo|Nueva versión|work-orders\/96/);
  }
});

test("Aprobar crea una orden y exige permiso de escritura en ambos módulos", () => {
  const restricted = render({ modules: { quotes: "write", "work-orders": "read" }, detail: quote }).html;
  assert.match(restricted, /Registrar rechazo/);
  assert.match(restricted, /permiso de edición en Órdenes/);
  assert.doesNotMatch(restricted, /Registrar aprobación/);
  assert.match(render({ role: "super_admin", detail: quote }).html, /Registrar aprobación/);
  assert.match(render({ detail: { ...quote, status: "approved", work_order_id: 96 } }).html, /work-orders\/96/);
  const expired = render({ detail: { ...quote, valid_until: "2026-12-13" } }).html;
  assert.match(expired, /Nueva versión/);
  assert.doesNotMatch(expired, /Registrar aprobación|Registrar rechazo/);
});

test("No se puede cotizar ni descartar si faltan datos o hay un borrador", () => {
  const rows = [{ ...request, status: "reviewing" }];
  for (const options of [{ pending: "quotes" }, { failure: "quotes" }, { quotes: [{ ...quote, status: "draft" }] }]) {
    const { html } = render({ rows, ...options });
    assert.doesNotMatch(html, /Crear cotización|Descartar/);
  }
  assert.match(render({ rows, quotes: [] }).html, /Crear cotización/);
});

test("Los perfiles de portal, el técnico y el administrador sin acceso no consultan Comercial ni por URL directa", () => {
  for (const role of ["client", "partner", "collaborator", "admin"]) {
    for (const detail of [undefined, quote]) {
      const { calls, html } = render({ role, modules: {}, detail });
      assert.deepEqual(calls, ["me", "navMe", "myAccess"]);
      assert.doesNotMatch(html, /COT-12-2|Instalación|Cliente reservado/);
    }
  }
});

test("Solo el superadmin puede abrir la configuración de topes", () => {
  assert.match(render({ role: "super_admin" }).html, /Topes de revisión/);
  assert.doesNotMatch(render().html, /Topes de revisión/);
  assert.doesNotMatch(render({ modules: { quotes: "read" } }).html, /Topes de revisión/);
});

test("En gerencia cuenta solo borradores con revisión pendiente en la última versión", () => {
  const pending = { ...quote, status: "draft", review_pending: true };
  const current = { ...pending, id: 5, number: "COT-12-3", version: 3, review_pending: false };
  const { html } = render({ quotes: [pending], filter: "queue=review" });
  assert.match(html, /data-queue="review" aria-pressed="true"[^>]*>En gerencia<strong>1/);
  assert.match(html, /COT-12-2/);
  assert.doesNotMatch(html, /Nueva sede/);
  assert.doesNotMatch(render({ quotes: [pending, current], filter: "queue=review" }).html, /COT-12/);
  assert.match(render({ quotes: [current, pending], filter: "queue=draft" }).html, /COT-12-3/);
  assert.doesNotMatch(render({ quotes: [pending], filter: "queue=draft" }).html, /COT-12-2/);
  assert.doesNotMatch(render({ quotes: [pending], filter: "queue=review", failure: "quotes" }).html, /COT-12-2/);
});

test("El acceso por vencimiento muestra las cotizaciones próximas y mantiene el filtro de solicitud", () => {
  const html = render({ filter: "queue=due" }).html;
  assert.match(html, /Vence hoy/);
  assert.doesNotMatch(html, /Nueva sede/);
  assert.doesNotMatch(render({ filter: "queue=due&request=13" }).html, /COT-12-2/);
  assert.match(render({ filter: "queue=no-existe" }).html, /Nueva sede/);
});

test("El detalle conserva la ficha emitida y distingue partidas opcionales", () => {
  const sample = { ...quote, status: "sent", catalog_snapshot: {
    title: "Fundador web", revision: 3, components: [{ title: "Correo", quantity: 5, unit: "cuentas", duration_months: 12 }],
  }, items: ["setup", "renewal", "optional"].map(billing => ({
    kind: "labor", description: "Instalación", billing, unit_price: "60", line_total: "60", quantity: "1",
  })) };
  const { html } = render({ detail: sample });
  for (const text of ["Fundador web", "Revisión 3", "5 cuentas", "12 meses", "Puesta en marcha", "Renovación", "Opcional (fuera del total)"]) {
    assert.ok(html.includes(text), text);
  }
});
