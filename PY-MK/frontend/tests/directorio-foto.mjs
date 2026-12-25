import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement: h } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function load(file, modules) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/components/directorio/${file}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => modules[name] ?? require(name), exports);
  return exports;
}

test("la foto subida se pide por la API y nunca como imagen directa", () => {
  const pedidas = [];
  const { FotoFicha } = load("foto-ficha.tsx", {
    "@tanstack/react-query": { useQuery: ({ queryKey, enabled }) => { if (enabled) pedidas.push(queryKey[1]); return { data: enabled ? "data:foto" : undefined }; } },
    "@/components/ui/avatar": { Avatar: ({ photo }) => h("i", null, photo ?? "iniciales") },
    "@/lib/api/client": {},
  });
  const draw = (photo) => renderToStaticMarkup(h(FotoFicha, { name: "Persona", size: "sm", photo }));
  assert.equal(draw("/api/v1/collaborators/7/photo?v=ab12"), "<i>data:foto</i>");
  assert.equal(draw("/api/v1/collaborators/7/photo"), "<i>data:foto</i>");
  assert.deepEqual(pedidas, ["/collaborators/7/photo?v=ab12", "/collaborators/7/photo"]);
  assert.equal(draw("https://example.org/foto.png"), "<i>https://example.org/foto.png</i>");
  assert.equal(draw(null), "<i>iniciales</i>");
  assert.equal(pedidas.length, 2);
});

test("un valor guardado fuera de la lista se conserva como opción", () => {
  const { availLabel, conActual, parseSkills } = load("ficha.ts", {});
  assert.deepEqual(conActual(["A", "B"], "Ninja Dev"), ["Ninja Dev", "A", "B"]);
  assert.deepEqual(conActual(["A", "B"], "B"), ["A", "B"]);
  assert.deepEqual([availLabel("BUSY"), availLabel("de viaje"), availLabel(null)], ["Ocupado", "de viaje", "Sin estado"]);
  assert.deepEqual(parseSkills("Python, AWS"), ["Python", "AWS"]);
});