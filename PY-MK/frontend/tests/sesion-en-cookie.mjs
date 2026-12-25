import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

function carga(ruta, modulos, globales) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${ruta}`, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  const nombres = Object.keys(globales);
  compileFunction(outputText, ["exports", "require", ...nombres])(exports, (n) => {
    if (!(n in modulos)) throw new Error(`Módulo sin simular: ${n}`);
    return modulos[n];
  }, ...nombres.map((n) => globales[n]));
  return exports;
}

function navegador({ hostname = "localhost", respuesta = { status: 200, ok: true, json: async () => ({}) } } = {}) {
  const datos = new Map();
  const llamadas = [];
  const localStorage = {
    getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, v), removeItem: (k) => datos.delete(k),
  };
  const window = { location: { hostname, pathname: "/" }, dispatchEvent: () => false };
  const globales = {
    window, localStorage, Event, process: { env: {} },
    fetch: async (url, opciones) => { llamadas.push([url, opciones]); return respuesta; },
  };
  const auth = carga("lib/auth.ts", {}, globales);
  const caducidad = carga("lib/session-expired.ts", { "@/lib/auth": auth }, globales);
  const cliente = carga("lib/api/client.ts", { "@/lib/auth": auth, "@/lib/session-expired": caducidad }, globales);
  return { datos, llamadas, auth, cliente, caducidad };
}

const token = (exp) => `cabecera.${btoa(JSON.stringify({ sub: "ana@example.org", exp }))}.firma`;
const DENTRO_DE_UNA_HORA = Math.floor(Date.now() / 1000) + 3600;
const ANA = { id: 1, role: "admin", email: "ana@example.org" };

test("el token no queda guardado en el navegador", () => {
  const { datos, auth } = navegador();
  datos.set("ninjasec_token", "resto-de-la-version-anterior");
  const t = token(DENTRO_DE_UNA_HORA);
  auth.persistSession(t, ANA);
  assert.equal(auth.hasSession(), true);
  assert.equal(datos.has("ninjasec_token"), false);
  assert.equal(datos.get("ninjasec_session"), String(DENTRO_DE_UNA_HORA * 1000));
  for (const guardado of datos.values()) assert.ok(!guardado.includes(t.split(".")[1]), guardado);
  auth.clearSession();
  assert.equal(datos.size, 0);
});

test("con sesión se manda la cookie y la cabecera propia, nunca el token", async () => {
  const { llamadas, auth, cliente } = navegador();
  await cliente.request("/auth/me");
  assert.equal(llamadas[0][1].headers["X-Sesion-Web"], undefined, "sin sesión la petición es anónima");
  auth.persistSession(token(DENTRO_DE_UNA_HORA), ANA);
  await cliente.request("/auth/me", { headers: { "X-Otra": "a" } });
  const { credentials, headers } = llamadas[1][1];
  assert.equal(credentials, "include");
  assert.deepEqual(headers, { "Content-Type": "application/json", "X-Sesion-Web": "1", "X-Otra": "a" });
  await cliente.requestPublic("/services/");
  assert.equal(llamadas[2][1].headers["X-Sesion-Web"], undefined, "lo público no lleva la sesión");
});

test("una sesión caducada o rechazada se cierra", async () => {
  const caducada = navegador();
  caducada.auth.persistSession(token(1), ANA);
  await assert.rejects(caducada.cliente.request("/auth/me"), caducada.caducidad.SessionExpiredError);
  assert.equal(caducada.llamadas.length, 0);
  assert.equal(caducada.auth.hasSession(), false);

  const rechazada = navegador({ respuesta: { status: 401, ok: false, json: async () => ({}) } });
  rechazada.auth.persistSession(token(DENTRO_DE_UNA_HORA), ANA);
  await assert.rejects(rechazada.cliente.request("/auth/me"), rechazada.caducidad.SessionExpiredError);
  assert.equal(rechazada.auth.hasSession(), false);
});

test("en desarrollo la API se busca en el mismo host de la página", () => {
  for (const hostname of ["localhost", "127.0.0.1"]) {
    assert.equal(navegador({ hostname }).cliente.API_BASE, `http://${hostname}:8024/api/v1`);
  }
});