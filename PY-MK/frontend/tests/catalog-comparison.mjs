import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const base = "app/(admin)/dashboard/catalog-devices/";

function load(file, fixtures = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(key => fixtures[key] ?? estados[key] ?? require(key), exports);
  return exports;
}

const comparison = load(base + "comparison.ts");
const printing = load(base + "print-comparison.ts");
const fixtures = {
  "@/components/ui/button": load("components/ui/button.tsx"),
  "@/components/ui/modal": load("components/ui/modal.tsx"),
  "./comparison": comparison,
  "./print-comparison": printing,
  "./comparison.module.css": {},
};
const { ComparisonDialog } = load(base + "comparison-dialog.tsx", fixtures);
const model = {
  id: 10, brand: "Prueba", model: "Serie X", category: "switch", port_count: 8, poe: false,
  managed: true, stackable: false, rack_mountable: true, power_consumption_w: 0, lifecycle_status: "active",
  tags: "TEXTO PRIVADO", datasheet_url: "https://example.invalid", instance_count: 987654,
  summary: { content: "TEXTO PRIVADO" },
};
const models = [model, { ...model, id: 20, model: "Serie Y", port_count: 16, poe: true,
  poe_budget_w: 60, power_consumption_w: null, lifecycle_status: "eol", eol_date: "2025-01-02" }];

test("Conserva el orden, limita a cuatro y permite reemplazar una selección", () => {
  const selected = [40, 20, 30, 10, 50].reduce(comparison.toggleModel, []);
  assert.deepEqual(selected, [40, 20, 30, 10]);
  assert.deepEqual(comparison.toggleModel(comparison.toggleModel(selected, 20), 50), [40, 30, 10, 50]);
  assert.deepEqual(comparison.toggleModel([10], 10), []);
});

test("El comparador distingue cero, no, sin dato y cambios en el ciclo de vida", () => {
  const rows = comparison.comparisonRows(models);
  const values = label => rows.find(row => row.label === label).values;
  assert.deepEqual(values("Consumo"), ["0 W", ""]);
  assert.deepEqual(values("PoE"), ["No", "Sí"]);
  assert.deepEqual(values("Presupuesto PoE"), ["", "60 W"]);
  assert.deepEqual(values("Ciclo de vida"), ["Activo", "Fin de vida"]);
  assert.deepEqual(values("Fin de vida"), ["", "2025-01-02"]);
  assert.ok(!rows.some(row => row.label === "Capa OSI"));
  assert.deepEqual(rows.filter(row => row.different).map(row => row.label),
    ["Puertos", "PoE", "Presupuesto PoE", "Consumo", "Ciclo de vida", "Fin de vida"]);
});

test("La tabla tiene encabezados semánticos y diferencias textuales, sin inventario ni enlaces", () => {
  const html = renderToStaticMarkup(React.createElement(ComparisonDialog, { models, onClose() {} }));
  assert.match(html, /aria-label="Especificaciones por modelo"/);
  assert.match(html, /scope="col">Prueba Serie X/);
  assert.match(html, /scope="row">Puertos/);
  assert.equal((html.match(/>Difiere</g) ?? []).length, 6);
  assert.match(html, /Sin dato/);
  assert.match(html, /Imprimir o guardar PDF/);
  assert.doesNotMatch(html, /987654|TEXTO PRIVADO|example\.invalid/);
});

test("Modelos distintos con especificaciones idénticas no generan diferencias", () => {
  const identical = [model, { ...model, id: 30, model: "Serie Z" }];
  const html = renderToStaticMarkup(React.createElement(ComparisonDialog, { models: identical, onClose() {} }));
  assert.match(html, /características registradas coinciden/);
  assert.doesNotMatch(html, /data-different/);
  assert.match(html, /type="checkbox" disabled=""/);
});

test("La impresión copia la tabla visible a un documento local independiente y admite reintentos", () => {
  let printed = 0;
  let contents;
  const page = {
    documentElement: {}, createElement: () => ({}),
    head: { querySelector: () => null, append() {} },
    body: { replaceChildren(...children) { contents = children; } },
  };
  const table = { cloneNode: deep => ({ deep }) };
  const frame = { contentDocument: page, contentWindow: { print() { printed++; } } };
  assert.throws(() => printing.printComparison({}, table, false), /Impresión no disponible/);
  printing.printComparison(frame, table, false);
  assert.match(contents[1].textContent, /filas con diferencias/);
  printing.printComparison(frame, table, true);
  assert.equal(printed, 2);
  assert.deepEqual(contents[2], { deep: true });
  assert.match(contents[1].textContent, /Solo se muestran las diferencias/);
});

function catalog(filtered, complete) {
  const Page = load(base + "page.tsx", {
    ...fixtures,
    "./comparison-dialog": { ComparisonDialog },
    "@/lib/api": {}, "@/lib/query-keys": { QK: { catalogDevices: filters => filters } },
    "@/components/ui/marca-icono": { ConMarca: ({ nombre }) => nombre },
    "next/link": ({ href, children }) => React.createElement("a", { href }, children),
    "@tanstack/react-query": { useQuery: ({ queryKey }) => "q" in queryKey ? filtered : complete },
  }).default;
  return renderToStaticMarkup(React.createElement(Page));
}

test("Se puede abrir la ficha sin seleccionar y se distinguen carga, error y cero resultados", () => {
  const ready = { data: models, isSuccess: true };
  const html = catalog(ready, ready);
  assert.match(html, /href="\/dashboard\/catalog-devices\/10"/);
  assert.match(html, /aria-label="Comparar Prueba Serie X"/);
  for (const [link] of html.matchAll(/<a [^>]+>.*?<\/a>/g)) assert.doesNotMatch(link, /<input/);
  assert.match(catalog({ isLoading: true }, {}), /Cargando catálogo/);
  assert.match(catalog({ isError: true }, {}), /No se pudo cargar el catálogo/);
  assert.match(catalog({ data: [] }, ready), /Sin modelos que coincidan/);
  const failed = catalog(ready, { isError: true });
  assert.match(failed, /No se pudo cargar la lista/);
  assert.match(failed, /Reintentar/);
});
