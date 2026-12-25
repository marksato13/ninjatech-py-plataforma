import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

function load(token, requestPublic) {
  const log = [];
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/lib/api/auth-api.ts", import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => name === "./client"
    ? { requestPublic: (...args) => { log.push(args); return requestPublic(); } }
    : { getStoredToken: () => token, clearSession: () => log.push("borrada") });
  return { log, cerrarSesion: exports.cerrarSesion };
}

test("salir borra la sesión local y anula el mismo token en el servidor", () => {
  const { log, cerrarSesion } = load("abc", async () => ({}));
  cerrarSesion();
  assert.deepEqual(log, ["borrada", ["/auth/logout",
    { method: "POST", keepalive: true, headers: { Authorization: "Bearer abc" } }]]);
});

test("sin conexión se sale igual, y sin token no se llama al servidor", async () => {
  const caido = load("abc", async () => { throw new Error("sin red"); });
  caido.cerrarSesion();
  await new Promise((r) => setTimeout(r, 0)); // un rechazo sin atender haría fallar la prueba
  assert.equal(caido.log[0], "borrada");
  const nadie = load(null, async () => ({}));
  nadie.cerrarSesion();
  assert.deepEqual(nadie.log, ["borrada"]);
});
