import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

function load(conSesion, requestPublic) {
  const log = [];
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/lib/api/auth-api.ts", import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => name === "./client"
    ? { SESSION_HEADERS: { "X-Sesion-Web": "1" }, requestPublic: (...args) => { log.push(args); return requestPublic(); } }
    : { hasSession: () => conSesion, clearSession: () => log.push("borrada") });
  return { log, cerrarSesion: exports.cerrarSesion };
}

test("salir borra la sesión local y pide al servidor que la anule", () => {
  const { log, cerrarSesion } = load(true, async () => ({}));
  cerrarSesion();
  assert.deepEqual(log, ["borrada", ["/auth/logout",
    { method: "POST", keepalive: true, credentials: "include", headers: { "X-Sesion-Web": "1" } }]]);
});

test("sin conexión se sale igual, y sin sesión no se llama al servidor", async () => {
  const caido = load(true, async () => { throw new Error("sin red"); });
  caido.cerrarSesion();
  await new Promise((r) => setTimeout(r, 0)); // un rechazo sin atender haría fallar la prueba
  assert.equal(caido.log[0], "borrada");
  const nadie = load(false, async () => ({}));
  nadie.cerrarSesion();
  assert.deepEqual(nadie.log, ["borrada"]);
});
