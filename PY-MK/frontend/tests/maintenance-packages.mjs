import { compileFunction } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const get = createRequire(import.meta.url);
function component(file) {
  const source = readFileSync(new URL("../src/components/" + file, import.meta.url), "utf8");
  const options = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };
  const result = ts.transpileModule(source, { fileName: file, compilerOptions: options });
  const exports = {};
  const deps = (name) => {
    if (name.endsWith(".css")) return { default: {} };
    if (name === "@/components/portal/etiquetas") return { fechaHora: (value) => value ?? "" };
    return get(name);
  };
  compileFunction(result.outputText, ["require","exports"])(deps, exports);
  return exports;
}
const { OFERTAS, AREAS_OFERTA } = component("servicios/ofertas.ts");
const { PackageDiagram } = component("servicios/package-diagram.tsx");
const { duration, maintenanceCsv } = component("ninja-dev/mantenimiento-datos.ts");

test("Cada área permite preparar una oferta, una meta y un paquete con componentes", () => {
  for (const area of AREAS_OFERTA) {
    const offers = OFERTAS.filter((item) => item.area === area);
    assert.ok(offers.some((o) => o.trainingGoal), area);
    assert.ok(offers.some((o) => o.type === "Servicio" && !o.trainingGoal), area);
    assert.ok(offers.some((o) => o.type === "Paquete"), area);
  }
  assert.equal(new Set(OFERTAS.map((o) => o.title)).size, OFERTAS.length);
  for (const offer of OFERTAS) {
    assert.ok(Array.isArray(offer.repositories), offer.title);
    assert.ok(offer.summary.length <= 255 && offer.tools.length <= 20);
    if (offer.type !== "Paquete") continue;
    assert.ok(offer.parts.length >= 2);
    const html = renderToStaticMarkup(React.createElement(PackageDiagram, offer));
    for (const part of offer.parts) {
      assert.ok(html.includes(part.title), part.title);
      for (const tool of part.tools) assert.ok(html.includes(tool), tool);
    }
  }
});

test("La composición muestra vigencia, cantidad y servicios que ya no se pueden vincular", () => {
  const html = renderToStaticMarkup(React.createElement(PackageDiagram, {
    title: "Inicial", parts: [{ title: "Buzón", quantity: 5, unit: "cuentas", duration_months: 12, unavailable: true }],
  }));
  assert.match(html, /5 cuentas · 12 meses/);
  assert.match(html, /No disponible/);
});

test("Una hora parcial se muestra en minutos. Un título del cliente no se interpreta como fórmula en el CSV", () => {
  assert.equal(duration(75), "1 h 15 min");
  assert.equal(duration(null), "Sin definir");
  const csv = maintenanceCsv(8, { month: "2026-12", revision: 0, tickets: [
    { id: 1, title: '  =SUM(1;2)\n"archivo"', minutes: 75, priority: "high", sla: "unconfigured" },
  ] });
  assert.ok(csv.includes(`"'=SUM(1;2) ""archivo"""`));
  assert.match(csv, /Sin acuerdo/);
});
