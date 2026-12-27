// D-06: en Servicios, el catálogo y las solicitudes fallan por separado y las solicitudes
// se pueden reintentar. En Trabajos, cada bloque se reintenta por su cuenta.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createRequire } from "node:module";
import { ApiError, montar } from "./soporte/pantalla.mjs";

const React = createRequire(import.meta.url)("react");
const catalogo = [{ id: 5, title: "Auditoría de red", summary: "Revisión completa" }];
const solicitudes = [{ id: 9, service_id: 5, status: "NEW", project_id: null, created_at: "2026-12-20T15:00:00" }];
const fixtures = {
  "@/components/ui/service-card": {
    ServiceCard: ({ service, children }) => React.createElement("article", null, service.title, children),
  },
};
const servicios = (fallan, api = {}) => montar("app/(portal)/portal/services/page.tsx", {
  api: { getServices: catalogo, getServiceRequests: solicitudes, ...api }, reales: ["components/portal/etiquetas"], fixtures, fallan,
});

test("Servicios: mientras cargan las solicitudes lo dice, sin tapar el catálogo", async () => {
  const p = await servicios({}, { getServiceRequests: () => new Promise(() => {}) });
  const html = p.render();
  assert.match(html, /Cargando tus solicitudes/);
  assert.match(html, /Auditoría de red/);
  assert.doesNotMatch(html, /Aún no has pedido/);
});

test("Servicios: si fallan las solicitudes, el catálogo sigue y se reintenta solo eso", async () => {
  const p = await servicios({ getServiceRequests: new TypeError("Sin conexión") });
  let html = p.render();
  assert.match(html, /No se pudieron cargar tus solicitudes. El catálogo sigue disponible./);
  assert.match(html, /Auditoría de red/);
  assert.match(html, /Solicitar cotización/);
  assert.doesNotMatch(html, /Aún no has pedido/);
  p.failures.clear();
  p.calls.length = 0;
  html = await p.press("Reintentar");
  assert.deepEqual(p.calls, ["getServiceRequests"]);
  assert.match(html, /1 solicitud</);
  assert.doesNotMatch(html, /role="alert"/);
});

test("Servicios: un rechazo de las solicitudes no ofrece reintentar", async () => {
  const html = (await servicios({ getServiceRequests: new ApiError("Acceso rechazado", 403) })).render();
  assert.match(html, /No se pudieron cargar tus solicitudes/);
  assert.doesNotMatch(html, /Reintentar/);
  assert.match(html, /Auditoría de red/);
});

test("Servicios: sin solicitudes lo dice, y no es un fallo", async () => {
  const html = (await servicios({}, { getServiceRequests: [] })).render();
  assert.match(html, /Aún no has pedido ningún servicio/);
  assert.doesNotMatch(html, /role="alert"/);
});

test("Servicios: si falla el catálogo, las solicitudes siguen", async () => {
  const html = (await servicios({ getServices: new TypeError("Sin conexión") })).render();
  assert.match(html, /No se pudo cargar el catálogo de servicios/);
  assert.match(html, /1 solicitud</);
});

test("Servicios: cerrar y reabrir el mismo servicio conserva lo escrito", async () => {
  const p = await servicios();
  p.render();
  await p.press("Solicitar cotización");
  p.type("Describe tu necesidad o proyecto", "Tres sedes y una VPN");
  p.modals.get("Solicitar: Auditoría de red")();
  p.render();
  const html = await p.press("Solicitar cotización");
  assert.match(html, /Tres sedes y una VPN<\/textarea>/);
});

const navegacion = (q = "") => ({
  useSearchParams: () => new URLSearchParams(q), usePathname: () => "/portal/work-orders", useRouter: () => ({ replace() {} }),
});
const trabajos = (fallan, { api = {}, q = "" } = {}) => montar("app/(portal)/portal/work-orders/page.tsx", {
  api: { getWorkRequests: [], getQuotes: [], getWorkOrders: [], ...api }, fallan, reales: ["components/portal/filtro-lista"],
  fixtures: { "@/components/ninja-dev/etiquetas": { fechaCorta: (d) => d, mensajeError: (e) => e?.message }, "next/navigation": navegacion(q) },
});

test("Trabajos: un bloque que falla se reintenta solo, los demás siguen", async () => {
  const p = await trabajos({ getQuotes: new TypeError("Sin conexión") });
  let html = p.render();
  assert.match(html, /No se pudo cargar: Sin conexión/);
  assert.match(html, /No tienes órdenes\./);
  assert.match(html, /No has pedido ningún trabajo\./);
  p.failures.clear();
  p.calls.length = 0;
  html = await p.press("Reintentar");
  assert.deepEqual(p.calls, ["getQuotes"]);
  assert.match(html, /No tienes cotizaciones\./);
});

test("Trabajos: un rechazo no ofrece reintentar", async () => {
  const html = (await trabajos({ getWorkOrders: new ApiError("Acceso rechazado", 403) })).render();
  assert.match(html, /No se pudo cargar: Acceso rechazado/);
  assert.doesNotMatch(html, /Reintentar/);
});

// D-28: buscar y filtrar, guardado en la dirección.
const datosTrabajos = {
  getQuotes: [{ id: 1, number: "COT-7", status: "sent", total: "10", currency: "PEN", valid_until: "2099-01-01" },
    { id: 2, number: "COT-8", status: "approved", total: "10", currency: "PEN", valid_until: "2099-01-01" }],
  getWorkOrders: [{ id: 3, number: "OT-1", title: "Cambio de cámara", status: "completed" },
    { id: 4, number: "OT-2", title: "Cableado", status: "in_progress" }],
  getWorkRequests: [{ id: 5, title: "Revisar cámaras", status: "new", created_at: "2026-12-20" }],
};

test("Trabajos: la búsqueda y el estado salen de la dirección y se aplican a los tres bloques", async () => {
  const todo = (await trabajos({}, { api: datosTrabajos })).render();
  assert.match(todo, /5 resultados/);
  const pendientes = (await trabajos({}, { api: datosTrabajos, q: "estado=pendiente" })).render();
  assert.match(pendientes, /COT-7/);
  assert.match(pendientes, /OT-1: Cambio de cámara/);
  assert.doesNotMatch(pendientes, /COT-8|OT-2|Revisar cámaras/);
  assert.match(pendientes, /2 resultados/);
  // Sin tildes ni mayúsculas: «CAMARA» encuentra «cámara».
  const buscado = (await trabajos({}, { api: datosTrabajos, q: "q=CAMARA" })).render();
  assert.match(buscado, /Cambio de cámara/);
  assert.match(buscado, /Revisar cámaras/);
  assert.doesNotMatch(buscado, /COT-7|Cableado/);
  assert.match(buscado, /Quitar filtros/);
});

test("Trabajos: sin resultados ofrece quitar los filtros, y una lista vacía no", async () => {
  const nada = (await trabajos({}, { api: datosTrabajos, q: "q=inexistente" })).render();
  assert.match(nada, /Sin resultados con estos filtros/);
  assert.match(nada, /Nada con estos filtros\./);
  const vacia = (await trabajos({}, { q: "q=inexistente" })).render();
  assert.doesNotMatch(vacia, /Sin resultados con estos filtros/);
  assert.match(vacia, /No tienes cotizaciones\./);
});

test("Las dos páginas no tienen estilos en línea", () => {
  for (const page of ["services", "work-orders"]) {
    assert.doesNotMatch(readFileSync(new URL(`../src/app/(portal)/portal/${page}/page.tsx`, import.meta.url), "utf8"), /style=\{\{/, page);
  }
});
