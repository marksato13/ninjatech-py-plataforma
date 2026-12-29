// D-03: la ficha de una cotización o de una orden del portal dice por qué no se puede
// mostrar (dirección no válida, no encontrada o corte) y ofrece volver o reintentar.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const h = React.createElement;

function load(file, fixtures) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? require(name), exports);
  return exports;
}

const session = load("lib/session-expired.ts", { "@/lib/auth": { clearSession() {} } });
const { ApiError, SessionExpiredError } = session;
const quote = { id: 4, number: "COT-12-2", status: "sent", valid_until: "2026-12-31", total: "120.00", currency: "PEN", items: [], events: [] };
const order = { id: 7, number: "OT-7", title: "Cableado de la sede", status: "in_progress", client_id: 2, events: [] };

/** `query` es lo que devuelve useQuery; `id` es el segmento de la dirección. */
function render(page, { id, query }) {
  const seen = { retry: null, refetches: 0, keys: [] };
  const fixtures = {
    "next/link": ({ href, children }) => h("a", { href }, children),
    "next/navigation": { useParams: () => ({ id }) },
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useMutation: () => ({ isPending: false }),
      useQuery: (options) => {
        seen.keys.push(options.queryKey);
        seen.enabled = options.enabled;
        seen.retryRule = options.retry;
        return { isLoading: false, isFetching: false, data: undefined, error: null, ...query, refetch: () => { seen.refetches++; } };
      },
    },
    "@/lib/api": {}, "@/lib/alerts": {},
    "@/lib/session-expired": session,
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, key) => (arg) => [key, arg] }) },
    "@/components/ninja-dev/etiquetas": { fechaCorta: (day) => day, mensajeError: (e) => e?.message },
    "@/components/ordenes/etiquetas": { COTIZACION: {}, ORDEN: {}, dinero: (total) => total },
    "@/components/ordenes/descargar-cotizacion": { DescargarCotizacion: () => "Descargar PDF" },
    "@/components/ordenes/piezas": {
      Insignia: () => null, Historial: () => null,
      ItemsDeCotizacion: () => "Partidas de la cotización",
      DatosDeOrden: ({ o }) => `Datos de ${o.title}`,
    },
    "@/components/ordenes/work-order-projects": { WorkOrderProjects: () => null },
    "@/components/ordenes/valoracion": { ValorarOrden: () => null, OpinionClientes: () => "Opinión de los clientes" },
    "@/components/ordenes/ordenes.module.css": {},
    "@/components/ui/query-state": {
      LoadingState: ({ children }) => h("p", { role: "status" }, children),
      ErrorState: ({ children, onRetry }) => {
        seen.retry = onRetry ?? null;
        return h("div", { role: "alert" }, children, onRetry ? h("button", null, "Reintentar") : null);
      },
    },
  };
  fixtures["@/components/ordenes/estado-detalle"] = load("components/ordenes/estado-detalle.tsx", fixtures);
  const Page = load(`app/(portal)/portal/${page}/[id]/page.tsx`, fixtures).default;
  return { html: renderToStaticMarkup(h(Page)), seen };
}

const pages = [
  ["quotes", "la cotización", quote, /Partidas de la cotización/],
  ["work-orders", "la orden", order, /Datos de Cableado de la sede/],
];

for (const [page, que, data, ficha] of pages) {
  test(`${page}: una dirección no válida no consulta y lo dice`, () => {
    for (const id of ["abc", "0", "-3", "1.5", "01"]) {
      const { html, seen } = render(page, { id, query: {} });
      assert.equal(seen.enabled, false, id);
      assert.match(html, new RegExp(`Esta dirección no corresponde a ${que}`));
      assert.match(html, /href="\/portal\/work-orders"[^>]*>Volver a trabajos y cotizaciones/);
      assert.doesNotMatch(html, /Reintentar/);
    }
  });

  test(`${page}: 403 y 404 dan el mismo mensaje, sin reintentar ni revelar la empresa`, () => {
    const texts = [403, 404].map((status) => {
      const { html } = render(page, { id: "9", query: { error: new ApiError(`Detalle interno ${status}`, status) } });
      assert.match(html, new RegExp(`No encontramos ${que}`));
      assert.match(html, /Volver a trabajos y cotizaciones/);
      assert.doesNotMatch(html, /Reintentar|Detalle interno|empresa/);
      return html;
    });
    assert.equal(texts[0], texts[1]);
  });

  test(`${page}: un corte de red ofrece reintentar y volver`, () => {
    for (const error of [new TypeError("Failed to fetch"), new ApiError("Servicio no disponible", 503)]) {
      const { html, seen } = render(page, { id: "9", query: { error } });
      assert.match(html, new RegExp(`No se pudo cargar ${que} por un problema de conexión`));
      assert.match(html, /Volver a trabajos y cotizaciones/);
      assert.match(html, /Reintentar/);
      seen.retry();
      assert.equal(seen.refetches, 1);
    }
  });

  test(`${page}: si falla una actualización, la ficha cargada se queda con un aviso`, () => {
    const { html, seen } = render(page, { id: "9", query: { data, error: new TypeError("Failed to fetch") } });
    assert.match(html, ficha);
    assert.match(html, new RegExp(`No se pudo actualizar ${que}. Se muestran los últimos datos cargados.`));
    seen.retry();
    assert.equal(seen.refetches, 1);
  });

  test(`${page}: una denegación al actualizar retira la ficha`, () => {
    for (const error of [new ApiError("x", 404), new ApiError("x", 403), new SessionExpiredError()]) {
      const { html } = render(page, { id: "9", query: { data, error } });
      assert.doesNotMatch(html, ficha);
      assert.doesNotMatch(html, /Reintentar/);
    }
  });

  test(`${page}: con datos y sin fallo, muestra la ficha sin avisos`, () => {
    const { html, seen } = render(page, { id: "9", query: { data } });
    assert.match(html, ficha);
    assert.doesNotMatch(html, /role="alert"/);
    assert.deepEqual(seen.keys[0][1], 9);
  });
}

test("Solo un corte se reintenta solo; 403, 404 y la sesión no", () => {
  const { seen } = render("quotes", { id: "9", query: {} });
  assert.equal(seen.retryRule(0, new TypeError("Failed to fetch")), true);
  assert.equal(seen.retryRule(1, new TypeError("Failed to fetch")), false);
  for (const error of [new ApiError("x", 403), new ApiError("x", 404), new ApiError("x", 401), new SessionExpiredError()])
    assert.equal(seen.retryRule(0, error), false);
});
