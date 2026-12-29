// D-46: la plataforma se instala en el celular y muestra una página clara sin conexión.
// En el equipo solo se guarda la página sin conexión y su icono: nunca respuestas de la API.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

const ORIGEN = "https://plataforma.example.com";

function trabajador({ red } = {}) {
  const oyentes = {};
  const almacen = new Map(); // nombre de caché → Map(ruta → respuesta)
  const escrituras = [];
  const caches = {
    async open(nombre) {
      if (!almacen.has(nombre)) almacen.set(nombre, new Map());
      const c = almacen.get(nombre);
      return {
        async addAll(rutas) { for (const r of rutas) { c.set(r, `guardado:${r}`); escrituras.push(r); } },
        async put(req) { escrituras.push(String(req.url ?? req)); },
        async match(ruta) { return c.get(ruta); },
      };
    },
    async keys() { return [...almacen.keys()]; },
    async delete(nombre) { return almacen.delete(nombre); },
  };
  const estado = { saltoEspera: false, reclamo: false };
  const self = {
    location: new URL(ORIGEN),
    addEventListener: (tipo, fn) => { oyentes[tipo] = fn; },
    skipWaiting: async () => { estado.saltoEspera = true; },
    clients: { claim: async () => { estado.reclamo = true; } },
  };
  const llamadasRed = [];
  const fetch = async (req) => { llamadasRed.push(req.url); return red ? red(req) : `red:${req.url}`; };
  vm.runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), { self, caches, fetch, URL, Promise });
  async function disparar(tipo, extra = {}) {
    let promesa;
    let respuesta;
    oyentes[tipo]({ ...extra, waitUntil: (p) => { promesa = p; }, respondWith: (p) => { respuesta = p; } });
    await promesa;
    return respuesta === undefined ? undefined : await respuesta;
  }
  return { disparar, almacen, escrituras, estado, llamadasRed };
}

const pedir = (ruta, extra = {}) => ({ request: { url: `${ORIGEN}${ruta}`, method: "GET", mode: "navigate", ...extra } });

test("al instalarse guarda solo la página sin conexión y su icono, y no espera a cerrar pestañas", async () => {
  const sw = trabajador();
  await sw.disparar("install");
  assert.deepEqual(sw.escrituras, ["/sin-conexion.html", "/icons/icono-192.png"]);
  assert.equal(sw.estado.saltoEspera, true);
});

test("una versión nueva borra las cachés anteriores y toma el control", async () => {
  const sw = trabajador();
  sw.almacen.set("ninjatech-v0", new Map([["/viejo", "x"]]));
  await sw.disparar("install");
  await sw.disparar("activate");
  assert.deepEqual([...sw.almacen.keys()], ["ninjatech-v1"]);
  assert.equal(sw.estado.reclamo, true);
});

test("con red, cada página va a la red y no se guarda nada", async () => {
  const sw = trabajador();
  await sw.disparar("install");
  const antes = sw.escrituras.length;
  assert.equal(await sw.disparar("fetch", pedir("/portal/projects")), `red:${ORIGEN}/portal/projects`);
  assert.equal(sw.escrituras.length, antes);
});

test("sin red, abrir una página muestra la página sin conexión", async () => {
  const sw = trabajador({ red: () => Promise.reject(new TypeError("sin red")) });
  await sw.disparar("install");
  assert.equal(await sw.disparar("fetch", pedir("/dashboard")), "guardado:/sin-conexion.html");
});

test("la API, los datos y otros orígenes nunca pasan por el trabajador", async () => {
  const sw = trabajador();
  await sw.disparar("install");
  const antes = sw.escrituras.length;
  for (const evento of [
    pedir("/api/v1/clients/"),
    pedir("/api/v1/projects/", { mode: "cors" }),
    pedir("/portal/inventory", { mode: "cors" }),
    pedir("/portal/tickets", { method: "POST" }),
    { request: { url: "https://otro.example.com/", method: "GET", mode: "navigate" } },
  ]) {
    assert.equal(await sw.disparar("fetch", evento), undefined, evento.request.url);
  }
  assert.deepEqual(sw.llamadasRed, []);
  assert.equal(sw.escrituras.length, antes);
});

test("el manifiesto da nombre, icono e inicio, y los iconos existen", () => {
  const fuente = readFileSync(new URL("../src/app/manifest.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(fuente, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const m = { exports: {} };
  new Function("module", "exports", "require", outputText)(m, m.exports, () => ({ SITIO_NOMBRE: "Ninja Tech", SITIO_DESCRIPCION: "x" }));
  const manifiesto = m.exports.default();
  assert.equal(manifiesto.name, "Ninja Tech");
  assert.equal(manifiesto.display, "standalone");
  assert.equal(manifiesto.start_url, "/login");
  assert.ok(manifiesto.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));
  for (const icono of manifiesto.icons) assert.ok(existsSync(new URL(`../public${icono.src}`, import.meta.url)), icono.src);
});

test("la página sin conexión no muestra ni pide datos", () => {
  const html = readFileSync(new URL("../public/sin-conexion.html", import.meta.url), "utf8");
  assert.match(html, /No hay conexión/);
  assert.doesNotMatch(html, /<script|fetch\(|\/api\//);
});
