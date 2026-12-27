// D-28: el modelo común de búsqueda y filtro del portal.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

function cargar(q, rutas) {
  const file = "components/portal/filtro-lista.tsx";
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const estado = [];
  let i = 0;
  const fixtures = {
    react: { ...require("react"), useState: (v) => { const k = i++; if (!(k in estado)) estado[k] = v; return [estado[k], (x) => { estado[k] = x; }]; } },
    "next/navigation": { useSearchParams: () => new URLSearchParams(q), usePathname: () => "/portal/projects",
      useRouter: () => ({ replace: (r) => rutas.push(r) }) },
    "@/components/ui/empty-state": { EmptyState: () => null }, "./filtro-lista.module.css": {},
  };
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (n) => fixtures[n] ?? require(n));
  return { ...exports, usar: (d) => { i = 0; return exports.useFiltroUrl(d); } };
}

test("buscar ignora mayúsculas y tildes y pide todas las palabras", () => {
  const { coincide } = cargar("", []);
  assert.ok(coincide(["Cambio de cámara"], "CAMARA"));
  assert.ok(coincide(["OT-1", "Cambio de cámara"], "ot-1 cambio"));
  assert.ok(!coincide(["Cableado"], "camara"));
  assert.ok(!coincide(["OT-1", "Cableado"], "ot-1 camara"));
  assert.ok(coincide(["lo que sea", null], "   "));
});

test("lo elegido se lee de la dirección y se escribe en ella, sin el valor por defecto", () => {
  const rutas = [];
  const m = cargar("q=red&estado=cerrados&otro=1", rutas);
  const f = m.usar("abiertos");
  assert.equal(f.q, "red");
  assert.equal(f.estado, "cerrados");
  assert.equal(f.hay, true);
  f.cambiar({ estado: "abiertos" });
  assert.equal(rutas.at(-1), "/portal/projects?q=red&otro=1");
  f.cambiar({ q: "red sede" });
  assert.equal(rutas.at(-1), "/portal/projects?q=red+sede&estado=cerrados&otro=1");
  f.limpiar();
  assert.equal(rutas.at(-1), "/portal/projects?otro=1");
  const vacio = cargar("", []).usar("abiertos");
  assert.equal(vacio.estado, "abiertos");
  assert.equal(vacio.hay, false);
});
