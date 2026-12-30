// D-45: avisos del cliente en el portal. Qué sale y a quién lo prueba el servidor
// (tests/test_avisos_cliente.py); aquí, las fechas, el orden y la campana.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { montar } from "./soporte/pantalla.mjs";

const fuente = readFileSync(new URL("../src/components/portal/avisos-logica.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(fuente, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const m = { exports: {} };
new Function("module", "exports", "require", outputText)(m, m.exports, () => ({}));
const { cuando, ordenar, cifra, instante } = m.exports;

const aviso = (key, at, read = false, extra = {}) => ({
  key, kind: "orden", title: `Aviso ${key}`, detail: null, href: `/portal/work-orders/${key.length}`, at, read, ...extra,
});

test("el instante del servidor es UTC aunque no traiga zona", () => {
  assert.equal(instante("2026-12-30T05:00:00"), Date.UTC(2026, 11, 30, 5));
  assert.equal(instante("2026-12-30T05:00:00Z"), Date.UTC(2026, 11, 30, 5));
});

test("cuándo: minutos, horas, ayer y el día en Lima", () => {
  const ahora = Date.UTC(2026, 11, 30, 15, 0); // 10:00 en Lima
  assert.equal(cuando("2026-12-30T14:59:40", ahora), "ahora");
  assert.equal(cuando("2026-12-30T14:20:00", ahora), "hace 40 min");
  assert.equal(cuando("2026-12-30T06:00:00", ahora), "hace 9 h");
  // 08:00 del 29 en Lima, 26 h antes: ayer.
  assert.equal(cuando("2026-12-29T13:00:00", ahora), "ayer");
  // 23:30 del 28 en Lima es 04:30 UTC del 29: a la 01:00 del 30 en Lima fue anteayer, el 28.
  assert.equal(cuando("2026-12-29T04:30:00", Date.UTC(2026, 11, 30, 6, 0)), "28/12");
  // 22:00 del 26 en Lima es 03:00 UTC del 27: el día que se muestra es el 26.
  assert.equal(cuando("2026-12-27T03:00:00", ahora), "26/12");
});

test("lo sin leer va primero y, dentro, lo más reciente arriba", () => {
  const lista = ordenar([
    aviso("a", "2026-12-30T10:00:00", true), aviso("b", "2026-12-29T10:00:00"),
    aviso("c", "2026-12-30T09:00:00"), aviso("d", "2026-12-30T11:00:00", true),
  ]);
  assert.deepEqual(lista.map((n) => n.key), ["c", "b", "d", "a"]);
});

test("la cifra de la campana se corta en 9+", () => {
  assert.equal(cifra(3), "3");
  assert.equal(cifra(10), "9+");
});

async function campana({ datos, fallan = {} } = {}) {
  const errores = [];
  const p = await montar("components/portal/avisos-cliente.tsx", {
    exportar: "AvisosCliente", reales: ["components/portal/avisos-logica"], fallan, mutaciones: true,
    api: {
      getClientNotices: datos ?? { items: [aviso("orden:1", "2026-12-30T10:00:00"), aviso("ticket:2", "2026-12-29T10:00:00", true)], unread: 1 },
      markClientNoticesRead: (keys) => ({ items: [], unread: 0, keys }),
      markAllClientNoticesRead: { items: [], unread: 0 },
    },
    fixtures: { "@/lib/alerts": { notifyError: (t) => errores.push(t) } },
  });
  return { ...p, errores };
}

test("la campana dice cuántos hay sin leer y abre la lista con cada aviso enlazado a su ficha", async () => {
  const p = await campana();
  const cerrada = p.render();
  assert.match(cerrada, /aria-label="Avisos, 1 sin leer"/);
  assert.match(cerrada, /aria-expanded="false"/);
  const html = await p.press("Avisos, 1 sin leer");
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /href="\/portal\/work-orders\/7"[^>]*>.*Aviso orden:1/s);
  assert.match(html, /, sin leer<\/span>/);
  // Lo sin leer va primero.
  assert.ok(html.indexOf("Aviso orden:1") < html.indexOf("Aviso ticket:2"));
  assert.match(html, /Marcar todo como leído/);
});

test("marcar uno envía solo su clave; marcar todo usa la ruta de todos", async () => {
  const p = await campana();
  await p.press("Avisos, 1 sin leer");
  await p.press("Marcar como leído: Aviso orden:1");
  await p.esperar();
  assert.deepEqual(p.llamadas.find(([n]) => n === "markClientNoticesRead"), ["markClientNoticesRead", [["orden:1"]]]);
  await p.press("Marcar todo como leído");
  await p.esperar();
  assert.equal(p.calls.includes("markAllClientNoticesRead"), true);
  // Un aviso ya leído no ofrece marcarlo otra vez.
  assert.equal(p.buttons.has("Marcar como leído: Aviso ticket:2"), false);
});

test("sin avisos lo dice, y sin nada pendiente no ofrece marcar", async () => {
  const p = await campana({ datos: { items: [], unread: 0 } });
  assert.match(p.render(), /aria-label="Avisos"/);
  const html = await p.press("Avisos");
  assert.match(html, /No hay novedades en los últimos 30 días/);
  assert.doesNotMatch(html, /Marcar todo como leído/);
});

test("si no cargan, avisa y deja reintentar", async () => {
  const p = await campana({ fallan: { getClientNotices: new TypeError("Sin conexión") } });
  const html = await p.press("Avisos");
  assert.match(html, /No se pudieron cargar los avisos/);
  assert.ok(p.buttons.has("Reintentar"));
});

test("si falla marcar como leído, se avisa", async () => {
  const p = await campana({ fallan: { markAllClientNoticesRead: new TypeError("Sin conexión") } });
  await p.press("Avisos, 1 sin leer");
  await p.press("Marcar todo como leído");
  await p.esperar();
  assert.deepEqual(p.errores, ["No se pudo marcar como leído"]);
});
