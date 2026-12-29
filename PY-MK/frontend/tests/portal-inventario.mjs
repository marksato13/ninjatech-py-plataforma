// D-05: el inventario del portal sigue visible aunque fallen las sedes, y distingue
// «sin equipos» de «ningún equipo coincide».
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ApiError, montar } from "./soporte/pantalla.mjs";

const equipos = [
  { id: 1, hostname: "fw-lima-01", device_type: "firewall", status: "active", vendor: null, model: "FG-60F" },
  { id: 2, hostname: "srv-archivos", device_type: "server", status: "pending_review", vendor: null, model: null },
];
const sedes = [{ id: 10, name: "Sede Lima" }, { id: 11, name: "Sede Arequipa" }];
const reales = ["components/portal/inventario/"];
const abrir = (fallan, api = {}) => montar("app/(portal)/portal/inventory/page.tsx", {
  api: { getAllClientSites: sedes, getDevices: equipos, ...api }, reales, fallan,
});

test("Si fallan las sedes, el inventario sigue visible y se reintenta solo eso", async () => {
  const p = await abrir({ getAllClientSites: new TypeError("Sin conexión") });
  let html = p.render();
  assert.match(html, /fw-lima-01/);
  assert.match(html, /srv-archivos/);
  assert.match(html, /No se pudieron cargar tus sedes. El inventario se muestra completo, sin filtro por sede./);
  assert.doesNotMatch(html, /Filtrar por sede/);
  p.failures.clear();
  p.calls.length = 0;
  html = await p.press("Reintentar");
  assert.deepEqual(p.calls, ["getAllClientSites"]);
  assert.match(html, /aria-label="Filtrar por sede"/);
  assert.match(html, /Sede Arequipa/);
  assert.doesNotMatch(html, /role="alert"/);
  assert.match(html, /fw-lima-01/);
});

test("Un rechazo de las sedes no ofrece reintentar y no oculta el inventario", async () => {
  const html = (await abrir({ getAllClientSites: new ApiError("Acceso rechazado", 403) })).render();
  assert.match(html, /No se pudieron cargar tus sedes/);
  assert.doesNotMatch(html, /Reintentar/);
  assert.match(html, /fw-lima-01/);
});

test("Sin equipos y ningún equipo coincide se dicen distinto", async () => {
  const vacio = (await abrir({}, { getDevices: [] })).render();
  assert.match(vacio, /Aún no hay equipos registrados/);
  assert.doesNotMatch(vacio, /Ningún equipo coincide|Quitar filtros/);

  const p = await abrir();
  p.render();
  let html = await p.press("Firewall");
  assert.match(html, /fw-lima-01/);
  assert.doesNotMatch(html, /srv-archivos/);
  html = p.type("Filtrar por estado", "pending_review");
  assert.match(html, /Ningún equipo coincide con estos filtros/);
  assert.doesNotMatch(html, /Aún no hay equipos/);
  html = await p.press("Quitar filtros");
  assert.match(html, /fw-lima-01/);
  assert.match(html, /srv-archivos/);
});

test("Una sede sin equipos es «ningún equipo coincide», no «sin equipos»", async () => {
  let enSede = false;
  const p = await montar("app/(portal)/portal/inventory/page.tsx", {
    api: { getAllClientSites: sedes, getDevices: () => (enSede ? [] : equipos) }, reales,
  });
  assert.match(p.render(), /fw-lima-01/);
  enSede = true;
  p.type("Filtrar por sede", "11");
  const html = await p.refresh();
  assert.match(html, /Ningún equipo coincide con estos filtros/);
});

test("Un fallo del inventario no se muestra como cero ni como vacío", async () => {
  const html = (await abrir({ getDevices: new TypeError("Sin conexión") })).render();
  assert.match(html, /No se pudo cargar el inventario/);
  assert.match(html, /Reintentar/);
  assert.doesNotMatch(html, /Aún no hay equipos|Ningún equipo|0 dispositivos|Mostrando/);
});

test("A 390 px cada dato de la tabla lleva su nombre y no hay estilos en línea", async () => {
  const html = (await abrir()).render();
  assert.match(html, /<span class="rotulo">Tipo: <\/span>Firewall/);
  assert.match(html, /<span class="rotulo">Estado: <\/span>/);
  for (const file of ["app/(portal)/portal/inventory/page.tsx", "components/portal/inventario/filtros.tsx", "components/portal/inventario/tabla.tsx"]) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), /style=\{\{/, file);
  }
});

// D-30: descargar en Excel lo que se ve, con los filtros elegidos.
const conAvisos = async (fallan = {}, api = {}) => {
  const avisos = [];
  const p = await montar("app/(portal)/portal/inventory/page.tsx", {
    api: { getAllClientSites: sedes, getDevices: equipos, exportMyDevicesXlsx: undefined, ...api }, reales, fallan,
    fixtures: { "@/lib/alerts": { notifyError: (t, d) => avisos.push([t, d]) } },
  });
  return { ...p, avisos };
};

test("Descargar Excel manda los filtros elegidos y nunca el cliente", async () => {
  const p = await conAvisos();
  p.render();
  await p.press("Descargar Excel");
  assert.deepEqual(p.llamadas.find(([n]) => n === "exportMyDevicesXlsx"), ["exportMyDevicesXlsx", [{}]]);
  p.type("Filtrar por sede", "11");
  await p.refresh();
  p.type("Filtrar por estado", "active");
  p.type("Filtrar por tipo", "Firewall");
  await p.press("Descargar Excel");
  const [, [filtros]] = p.llamadas.filter(([n]) => n === "exportMyDevicesXlsx").at(-1);
  assert.deepEqual(filtros, { site_id: 11, device_status: "active", tipo: "Firewall" });
  assert.equal(Object.keys(filtros).some((k) => k.includes("client")), false);
});

test("Si falla la descarga se avisa y los filtros siguen elegidos", async () => {
  const p = await conAvisos({ exportMyDevicesXlsx: new TypeError("Sin conexión") });
  p.render();
  p.type("Filtrar por estado", "active");
  const html = await p.press("Descargar Excel");
  assert.equal(p.avisos[0][0], "No se pudo descargar el inventario");
  assert.match(html, /<option value="active" selected="">/);
  assert.match(html, /Descargar Excel/);
});

test("Sin equipos que mostrar, o mientras falla la carga, no se ofrece descargar", async () => {
  assert.doesNotMatch((await conAvisos({}, { getDevices: [] })).render(), /Descargar Excel/);
  assert.doesNotMatch((await conAvisos({ getDevices: new TypeError("Sin conexión") })).render(), /Descargar Excel/);
  const p = await conAvisos();
  p.render();
  p.type("Filtrar por tipo", "Switch");
  assert.doesNotMatch(p.render(), /Descargar Excel/);
});
