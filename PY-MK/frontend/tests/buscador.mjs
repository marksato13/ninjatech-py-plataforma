// D-41: el buscador general. La seguridad de los resultados la prueba el servidor
// (tests/test_buscador_general.py); aquí, el teclado y las respuestas atrasadas.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const fuente = readFileSync(new URL("../src/components/dashboard/buscador-logica.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(fuente, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const m = { exports: {} };
new Function("module", "exports", "require", outputText)(m, m.exports, () => ({}));
const { agrupar, mover, esAtajo, crearBuscador, MINIMO } = m.exports;

const r = (type, id) => ({ type, id, title: `${type} ${id}`, subtitle: "", href: `/x/${type}/${id}` });

test("agrupa en orden fijo y numera para el teclado en ese mismo orden", () => {
  const grupos = agrupar([r("quote", 9), r("ticket", 3), r("client", 1), r("ticket", 4)]);
  assert.deepEqual(grupos.map((g) => g.titulo), ["Clientes", "Tickets", "Cotizaciones"]);
  assert.deepEqual(grupos.flatMap((g) => g.items.map((i) => [i.type, i.id, i.indice])),
    [["client", 1, 0], ["ticket", 3, 1], ["ticket", 4, 2], ["quote", 9, 3]]);
  assert.deepEqual(agrupar([]), []);
});

test("las flechas recorren los resultados y dan la vuelta", () => {
  assert.equal(mover(-1, 1, 3), 0);
  assert.equal(mover(-1, -1, 3), 2);
  assert.equal(mover(2, 1, 3), 0);
  assert.equal(mover(0, -1, 3), 2);
  assert.equal(mover(0, 1, 0), -1);
});

test("Ctrl+K y ⌘K abren; con Alt o Mayúsculas, no", () => {
  const e = (extra) => ({ key: "k", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra });
  assert.equal(esAtajo(e({ ctrlKey: true })), true);
  assert.equal(esAtajo(e({ metaKey: true, key: "K" })), true);
  assert.equal(esAtajo(e({ ctrlKey: true, shiftKey: true })), false);
  assert.equal(esAtajo(e({ ctrlKey: true, altKey: true })), false);
  assert.equal(esAtajo(e({})), false);
  assert.equal(MINIMO, 2);
});

test("una respuesta atrasada se descarta y la búsqueda anterior se cancela", async () => {
  const pendientes = [];
  const buscador = crearBuscador((q, signal) => new Promise((resolve) => pendientes.push({ q, signal, resolve })));
  const primera = buscador.pedir("za");
  const segunda = buscador.pedir("zafiro");
  assert.equal(pendientes[0].signal.aborted, true);
  assert.equal(pendientes[1].signal.aborted, false);
  // La segunda llega antes y la primera, tarde.
  pendientes[1].resolve({ results: [r("project", 2)] });
  pendientes[0].resolve({ results: [r("project", 1)] });
  assert.deepEqual(await segunda, { vigente: true, results: [r("project", 2)] });
  assert.deepEqual(await primera, { vigente: false });
});

test("un fallo solo se muestra si es de la última búsqueda", async () => {
  let n = 0;
  const buscador = crearBuscador(() => (n++ === 0 ? Promise.reject(new TypeError("corte")) : Promise.resolve({ results: [] })));
  const vieja = buscador.pedir("za");
  const nueva = buscador.pedir("zaf");
  assert.deepEqual(await vieja, { vigente: false });
  assert.deepEqual(await nueva, { vigente: true, results: [] });
  const sola = crearBuscador(() => Promise.reject(new TypeError("corte")));
  const r1 = await sola.pedir("za");
  assert.equal(r1.vigente, true);
  assert.ok(r1.error instanceof TypeError);
});

test("borrar el texto descarta lo que estaba en camino", async () => {
  let soltar;
  const buscador = crearBuscador(() => new Promise((resolve) => { soltar = resolve; }));
  const enCamino = buscador.pedir("zafiro");
  buscador.cancelar();
  soltar({ results: [r("client", 1)] });
  assert.deepEqual(await enCamino, { vigente: false });
});
