// D-04: en Mis sistemas y en Tickets del portal, un fallo se puede reintentar sin
// perder lo que ya se ve ni el ticket a medio escribir.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, montar } from "./soporte/pantalla.mjs";

const reales = ["components/ninja-dev/etiquetas", "components/portal/etiquetas"];
const sistema = {
  id: 3, name: "Tienda en línea", stack: "", status: "en_produccion", support_plan: "basico",
  warranty_until: null, warranty_expiring: false, description: null, environments: [],
};
const api = {
  getClientSystems: { systems: [sistema] },
  getDeployments: { deployments: [{ id: 1, system_id: 3, version: "v1.4.0", summary: "Pagos", deployed_at: "2026-12-20T15:00:00", result: "exitoso" }] },
  getSupportTickets: [],
};
const corte = () => new TypeError("Sin conexión");

const sistemas = (fallan) => montar("app/(portal)/portal/sistemas/page.tsx", { api, reales, fallan });
const navegacion = (q = "") => ({
  useSearchParams: () => new URLSearchParams(q), usePathname: () => "/portal/tickets", useRouter: () => ({ replace() {} }),
});
const tickets = (fallan, { datos = {}, q = "" } = {}) => montar("app/(portal)/portal/tickets/page.tsx", {
  api: { ...api, ...datos }, reales: [...reales, "components/portal/filtro-lista"], fallan,
  fixtures: { "next/navigation": navegacion(q) },
});

test("Mis sistemas: si fallan las versiones, los sistemas siguen y se reintenta solo eso", async () => {
  const s = await sistemas({ getDeployments: corte() });
  let html = s.render();
  assert.match(html, /Tienda en línea/);
  assert.match(html, /No se pudieron cargar las versiones publicadas. Tus sistemas siguen disponibles./);
  assert.match(html, /Las versiones no están disponibles ahora./);
  s.failures.clear();
  s.calls.length = 0;
  html = await s.press("Reintentar");
  assert.deepEqual(s.calls, ["getDeployments"]);
  assert.match(html, /v1\.4\.0/);
  assert.doesNotMatch(html, /role="alert"/);
});

test("Mis sistemas: un rechazo de las versiones no ofrece reintentar", async () => {
  const s = await sistemas({ getDeployments: new ApiError("Acceso rechazado", 403) });
  const html = s.render();
  assert.match(html, /No se pudieron cargar las versiones publicadas/);
  assert.doesNotMatch(html, /Reintentar/);
});

test("Mis sistemas: con versiones no hay aviso", async () => {
  const html = (await sistemas()).render();
  assert.match(html, /v1\.4\.0/);
  assert.doesNotMatch(html, /role="alert"/);
});

test("Tickets: si fallan los sistemas al pedir un cambio, reintentar no borra lo escrito", async () => {
  const t = await tickets({ getClientSystems: corte() });
  t.render();
  await t.press("Pedir un cambio");
  t.type("Qué quieres que cambie", "Botón de pago con Yape");
  let html = t.type("Detalle del cambio", "Que aparezca en el carrito");
  assert.match(html, /No se pudieron cargar tus sistemas. Lo que escribiste se conserva/);
  assert.match(html, /value="Botón de pago con Yape"/);
  t.failures.clear();
  t.calls.length = 0;
  html = await t.press("Reintentar");
  assert.deepEqual(t.calls, ["getClientSystems"]);
  assert.match(html, /<dialog[^>]*title="Pedir un cambio"/);
  assert.match(html, /<option value="3">Tienda en línea<\/option>/);
  assert.match(html, /value="Botón de pago con Yape"/);
  assert.match(html, /Que aparezca en el carrito<\/textarea>/);
});

test("Tickets: un rechazo de los sistemas no ofrece reintentar dentro del formulario", async () => {
  const t = await tickets({ getClientSystems: new ApiError("Acceso rechazado", 403) });
  t.render();
  const html = await t.press("Pedir un cambio");
  assert.match(html, /No se pudieron cargar tus sistemas/);
  assert.doesNotMatch(html, /Reintentar/);
});

test("Tickets: cerrar, cambiar de tipo o reabrir no borra el ticket a medio escribir", async () => {
  const t = await tickets();
  t.render();
  await t.press("Nuevo ticket");
  t.type("Sistema", "3");
  t.type("Título del ticket", "No carga el inicio");
  t.modals.get("Nuevo ticket")();
  t.render();
  let html = await t.press("Pedir un cambio");
  assert.match(html, /value="No carga el inicio"/);
  assert.match(html, /<option value="3" selected="">/);
  t.modals.get("Pedir un cambio")();
  t.render();
  html = await t.press("Nuevo ticket");
  assert.match(html, /value="No carga el inicio"/);
});

test("Tickets: mientras cargan los sistemas no dice que no hay ninguno", async () => {
  const t = await tickets({}, { datos: { getClientSystems: () => new Promise(() => {}) } });
  // La consulta de sistemas nunca termina: el resto ya respondió.
  t.render();
  const html = await t.press("Pedir un cambio");
  assert.match(html, /Cargando tus sistemas/);
  assert.doesNotMatch(html, /Aún no tienes sistemas/);
});

// D-28: buscar y filtrar tickets, guardado en la dirección.
const lista = [
  { id: 11, title: "La impresora no imprime", status: "open", priority: "medium", kind: "incidencia" },
  { id: 12, title: "Correo lento", status: "pending", priority: "low", kind: "incidencia" },
  { id: 13, title: "Impresora de recepción", status: "closed", priority: "low", kind: "incidencia" },
];

test("Tickets: por defecto los abiertos; la dirección elige estado y búsqueda", async () => {
  const abiertos = (await tickets({}, { datos: { getSupportTickets: lista } })).render();
  assert.match(abiertos, /La impresora no imprime/);
  assert.match(abiertos, /Correo lento/);
  assert.doesNotMatch(abiertos, /Impresora de recepción/);
  assert.match(abiertos, /2 tickets/);
  const buscado = (await tickets({}, { datos: { getSupportTickets: lista }, q: "estado=todos&q=impresora" })).render();
  assert.match(buscado, /La impresora no imprime/);
  assert.match(buscado, /Impresora de recepción/);
  assert.doesNotMatch(buscado, /Correo lento/);
  assert.match(buscado, /Quitar filtros/);
  const porNumero = (await tickets({}, { datos: { getSupportTickets: lista }, q: "estado=cerrados&q=%2313" })).render();
  assert.match(porNumero, /1 ticket</);
});

test("Tickets: sin resultados ofrece quitar los filtros; sin tickets lo dice sin culpar a los filtros", async () => {
  const nada = (await tickets({}, { datos: { getSupportTickets: lista }, q: "q=zzz" })).render();
  assert.match(nada, /Sin resultados con estos filtros/);
  const vacio = (await tickets({}, { q: "q=zzz" })).render();
  assert.match(vacio, /Todavía no tienes tickets/);
  assert.doesNotMatch(vacio, /Sin resultados/);
});

// D-45: un aviso abre su ticket con ?ticket=N; al cerrarlo no se vuelve a abrir solo.
test("Tickets: ?ticket=N abre ese ticket y cerrarlo lo deja cerrado", async () => {
  const detalle = { id: 11, kind: "incidencia", title: "La impresora no imprime", status: "open", priority: "medium",
    system_id: null, description: "No sale nada", resolution: null, opened_at: "2026-12-29T15:00:00", events: [] };
  const t = await tickets({}, { q: "ticket=11", datos: { getSupportTicket: detalle } });
  let html = await t.refresh();
  assert.match(html, /<dialog open="" title="Ticket #11">/);
  assert.match(html, /No sale nada/);
  assert.deepEqual(t.llamadas.find(([n]) => n === "getSupportTicket"), ["getSupportTicket", [11]]);
  t.modals.get("Ticket #11")();
  html = t.render();
  assert.doesNotMatch(html, /<dialog/);
});
