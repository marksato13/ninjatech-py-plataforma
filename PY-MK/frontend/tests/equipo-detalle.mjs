// D-09: las fichas internas de cotización y de orden, y el detalle de «Mis órdenes», dicen
// por qué no se pueden mostrar (dirección no válida, no encontrada o corte) con la misma
// solución que el portal (D-03), y las acciones por estado no cambian.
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
const quote = { id: 4, number: "COT-12-2", status: "sent", version: 2, request_id: 3, valid_until: "2026-12-31", items: [], events: [] };
const order = { id: 7, number: "OT-7", title: "Cableado de la sede", status: "completed", client_id: 2, assigned_to: 22, events: [] };
const viewer = { id: 22 };

/**
 * `queries` es lo que devuelve useQuery para cada clave (`quote`, `workOrder`, `workOrders`);
 * `id` es el segmento de la dirección; `assignedOnly` simula al técnico con solo sus órdenes.
 */
function render(file, { id = "9", queries = {}, assignedOnly = false, abierta = null } = {}) {
  const seen = { retry: null, refetches: 0, enabled: {}, retryRule: {} };
  const fixtures = {
    react: { ...React, useState: (initial) => [abierta ?? initial, () => {}] },
    "next/link": ({ href, children }) => h("a", { href }, children),
    "next/navigation": { useParams: () => ({ id }), useRouter: () => ({}) },
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useMutation: () => ({ isPending: false }),
      useQuery: (options) => {
        const [key] = options.queryKey;
        seen.enabled[key] = options.enabled;
        seen.retryRule[key] = options.retry;
        return {
          isLoading: false, isFetching: false, data: undefined, error: null, ...queries[key],
          refetch: () => { seen.refetches++; },
        };
      },
    },
    "@/lib/api": {}, "@/lib/alerts": {},
    "@/lib/session-expired": session,
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, key) => (arg) => [key, arg] }) },
    "@/components/ninja-dev/etiquetas": { fechaCorta: (day) => day, mensajeError: (e) => e?.message },
    "@/components/ordenes/etiquetas": { COTIZACION: {}, ORDEN: {}, diaDeLima: () => "2026-12-26" },
    "@/components/ordenes/descargar-cotizacion": { DescargarCotizacion: () => "Descargar PDF" },
    "@/components/ordenes/piezas": {
      Insignia: () => null, Historial: () => null,
      ItemsDeCotizacion: () => "Partidas de la cotización",
      DatosDeOrden: ({ o }) => `Datos de ${o.title}`,
    },
    "@/components/ordenes/work-order-projects": { WorkOrderProjects: () => null },
    "@/components/horas/anotar-horas": { AnotarHoras: () => null },
    "@/components/ordenes/asignar-orden": { AsignarOrden: () => null },
    "@/components/ordenes/editor-cotizacion": {
      ConflictCopy: () => null, EditorCotizacion: () => "Editor", ReviewSummary: () => null,
    },
    "@/components/ordenes/ordenes.module.css": {},
    "@/components/commercial/access": { useCommercialAccess: () => ({ canRead: () => true, canWrite: () => true }) },
    "@/components/dashboard/inicio/use-work-access": {
      useWorkAccess: () => ({ error: false, access: { viewer, assignedOnly, canRead: () => true, canWrite: () => true } }),
    },
    "../../work-requests/queue": { quoteStatus: (q) => q.status },
    "@/components/ui/modal": { Modal: ({ isOpen, children }) => (isOpen ? h("dialog", { open: true }, children) : null) },
    "@/components/ui/empty-state": { EmptyState: ({ title }) => title },
    "@/components/ui/query-state": {
      LoadingState: ({ children }) => h("p", { role: "status" }, children),
      ErrorState: ({ children, onRetry }) => {
        seen.retry = onRetry ?? null;
        return h("div", { role: "alert" }, children, onRetry ? h("button", null, "Reintentar") : null);
      },
    },
  };
  fixtures["@/components/ordenes/estado-detalle"] = load("components/ordenes/estado-detalle.tsx", fixtures);
  const Page = load(`app/(admin)/dashboard/${file}`, fixtures).default;
  return { html: renderToStaticMarkup(h(Page)), seen };
}

const fichas = [
  {
    nombre: "cotización", file: "quotes/[id]/page.tsx", key: "quote", que: "la cotización", data: quote,
    ficha: /Partidas de la cotización/, volver: /href="\/dashboard\/work-requests"[^>]*>Volver a solicitudes y cotizaciones/,
    acciones: /Registrar aprobación.*Registrar rechazo.*Nueva versión/s,
  },
  {
    nombre: "orden", file: "work-orders/[id]/page.tsx", key: "workOrder", que: "la orden", data: order,
    ficha: /Datos de Cableado de la sede/, volver: /href="\/dashboard\/work-orders"[^>]*>Volver a órdenes de trabajo/,
    acciones: /Registrar conformidad/,
  },
];

for (const { nombre, file, key, que, data, ficha, volver, acciones } of fichas) {
  test(`Ficha interna de ${nombre}: una dirección no válida no consulta y lo dice`, () => {
    for (const id of ["abc", "0", "-3", "1.5", "01"]) {
      const { html, seen } = render(file, { id });
      assert.notEqual(seen.enabled[key], true, id);
      assert.match(html, new RegExp(`Esta dirección no corresponde a ${que}`), id);
      assert.match(html, volver);
      assert.doesNotMatch(html, /Reintentar/);
    }
  });

  test(`Ficha interna de ${nombre}: 403 y 404 dan el mismo mensaje, sin reintentar ni detalles del servidor`, () => {
    const texts = [403, 404].map((status) => {
      const { html } = render(file, { queries: { [key]: { error: new ApiError(`Detalle interno ${status}`, status) } } });
      assert.match(html, new RegExp(`No encontramos ${que}`));
      assert.match(html, volver);
      assert.doesNotMatch(html, /Reintentar|Detalle interno/);
      return html;
    });
    assert.equal(texts[0], texts[1]);
  });

  test(`Ficha interna de ${nombre}: un corte de red ofrece reintentar y volver`, () => {
    for (const error of [new TypeError("Failed to fetch"), new ApiError("Servicio no disponible", 503)]) {
      const { html, seen } = render(file, { queries: { [key]: { error } } });
      assert.match(html, new RegExp(`No se pudo cargar ${que} por un problema de conexión`));
      assert.match(html, volver);
      seen.retry();
      assert.equal(seen.refetches, 1);
    }
  });

  test(`Ficha interna de ${nombre}: si falla una actualización, la ficha y sus acciones se quedan con un aviso`, () => {
    const { html, seen } = render(file, { queries: { [key]: { data, error: new TypeError("Failed to fetch") } } });
    assert.match(html, ficha);
    assert.match(html, acciones);
    assert.match(html, new RegExp(`No se pudo actualizar ${que}. Se muestran los últimos datos cargados.`));
    seen.retry();
    assert.equal(seen.refetches, 1);
  });

  test(`Ficha interna de ${nombre}: una denegación al actualizar retira la ficha`, () => {
    for (const error of [new ApiError("x", 404), new ApiError("x", 403), new SessionExpiredError()]) {
      const { html } = render(file, { queries: { [key]: { data, error } } });
      assert.doesNotMatch(html, ficha);
      assert.doesNotMatch(html, /Reintentar/);
    }
  });

  test(`Ficha interna de ${nombre}: sin fallo, muestra la ficha y las acciones de su estado`, () => {
    const { html, seen } = render(file, { queries: { [key]: { data } } });
    assert.match(html, ficha);
    assert.match(html, acciones);
    assert.doesNotMatch(html, /role="alert"/);
    assert.equal(seen.retryRule[key](0, new TypeError("Failed to fetch")), true);
    for (const error of [new ApiError("x", 403), new ApiError("x", 404), new SessionExpiredError()]) {
      assert.equal(seen.retryRule[key](0, error), false);
    }
  });
}

test("Ficha interna de orden: la de otro técnico se trata como no encontrada y vuelve a Mis órdenes", () => {
  const { html } = render("work-orders/[id]/page.tsx", {
    assignedOnly: true, queries: { workOrder: { data: { ...order, assigned_to: 99 } } },
  });
  assert.match(html, /No encontramos la orden/);
  assert.match(html, /href="\/dashboard\/mis-ordenes"[^>]*>Volver a mis órdenes/);
  assert.doesNotMatch(html, /Datos de|Reintentar/);
});

const lista = { workOrders: { data: [{ ...order, status: "in_progress" }] } };

test("Mis órdenes: el detalle distingue un corte, que se reintenta, de una orden que ya no está", () => {
  const corte = render("mis-ordenes/page.tsx", { abierta: order, queries: { ...lista, workOrder: { error: new TypeError("Failed to fetch") } } });
  assert.match(corte.html, /No se pudo cargar la orden por un problema de conexión/);
  corte.seen.retry();
  assert.equal(corte.seen.refetches, 1);

  for (const status of [403, 404]) {
    const { html } = render("mis-ordenes/page.tsx", { abierta: order, queries: { ...lista, workOrder: { error: new ApiError("Detalle interno", status) } } });
    assert.match(html, /Esta orden ya no está disponible para tu cuenta/);
    assert.doesNotMatch(html, /Reintentar|Detalle interno/);
  }
});

test("Mis órdenes: si falla una actualización del detalle, se queda con un aviso, y la lista conserva sus acciones", () => {
  const { html } = render("mis-ordenes/page.tsx", {
    abierta: order, queries: { ...lista, workOrder: { data: order, error: new TypeError("Failed to fetch") } },
  });
  assert.match(html, /Datos de Cableado de la sede/);
  assert.match(html, /No se pudo actualizar la orden/);
  assert.match(html, /Terminar.*Pausar.*Ver detalle/s);
  assert.equal(render("mis-ordenes/page.tsx", { queries: lista }).seen.retryRule.workOrder, undefined);
});
