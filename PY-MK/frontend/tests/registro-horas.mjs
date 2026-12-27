import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// D-43: registro de horas.
const require = createRequire(import.meta.url);

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, name => fixtures[name] ?? require(name));
  return exports;
}

const datos = load("components/horas/datos.ts");

test("las horas se escriben con coma, punto o dos puntos y nunca negativas ni de más de 24 h", () => {
  assert.equal(datos.aMinutos("1,5"), 90);
  assert.equal(datos.aMinutos("1.25"), 75);
  assert.equal(datos.aMinutos("1:30"), 90);
  assert.equal(datos.aMinutos("45 min"), 45);
  assert.equal(datos.aMinutos("24"), 1440);
  for (const malo of ["", "0", "-1", "-1,5", "24,1", "25", "abc", "1:75", "0:00"]) {
    assert.equal(datos.aMinutos(malo), null, malo);
  }
  assert.equal(datos.textoHoras(90), "1 h 30 min");
  assert.equal(datos.textoHoras(60), "1 h");
  assert.equal(datos.textoHoras(15), "15 min");
  assert.equal(datos.aCampo(90), "1,5");
  assert.equal(datos.inicioDeMes("2026-12-27"), "2026-12-01");
});

function render(file, exportName, props, query) {
  const fixtures = {
    "@tanstack/react-query": {
      useQuery: () => query,
      useMutation: () => ({ isPending: false, mutate() {} }),
      useQueryClient: () => ({ invalidateQueries() {} }),
    },
    "@/components/ordenes/etiquetas": { diaDeLima: () => "2026-12-27" },
    "@/components/portal/etiquetas": { diaSinHora: dia => `día ${dia}` },
    "@/components/ninja-dev/etiquetas": { mensajeError: e => e?.message },
    "@/components/ui/query-state": {
      LoadingState: ({ children }) => React.createElement("p", { role: "status" }, children),
      ErrorState: ({ children, onRetry }) => React.createElement("div", { role: "alert" }, children,
        onRetry ? React.createElement("button", null, "Reintentar") : null),
    },
    "@/components/ui/modal": { Modal: ({ isOpen, children }) => (isOpen ? children : null) },
    "@/lib/api": {},
    "@/lib/alerts": {},
    "@/lib/query-keys": { QK: { timeEntries: f => ["time-entries", f], timeEntriesAll: () => ["time-entries"],
      timeSummary: f => ["summary", f] } },
    "./datos": datos,
    "./horas.module.css": {},
  };
  const Component = load(file, fixtures)[exportName];
  return renderToStaticMarkup(React.createElement(Component, props));
}

const entrada = { id: 4, minutes: 90, work_date: "2026-12-26", note: "Pruebas de enlace" };

test("el panel deja anotar con el día de hoy puesto y corregir o quitar lo propio", () => {
  const html = render("components/horas/anotar-horas.tsx", "PanelHoras", { destino: { task_id: 7 } },
    { isPending: false, isError: false, data: [entrada, { ...entrada, id: 5, minutes: 30, note: null }] });
  assert.match(html, /<label[^>]*><span>Horas<\/span><input[^>]*inputMode="decimal"/);
  assert.match(html, /<span>Día<\/span><input type="date" max="2026-12-27" value="2026-12-27"/);
  assert.match(html, /maxLength="500"/);
  assert.match(html, /Guardar horas/);
  assert.match(html, /Total: <strong>2 h<\/strong>/);
  assert.match(html, /aria-label="Corregir horas del día 2026-12-26"/);
  assert.match(html, /aria-label="Quitar horas del día 2026-12-26"/);
  assert.match(html, /Pruebas de enlace/);
});

test("el panel distingue carga, fallo con reintento y lista vacía", () => {
  const panel = query => render("components/horas/anotar-horas.tsx", "PanelHoras", { destino: { work_order_id: 3 } }, query);
  assert.match(panel({ isPending: true }), /role="status">Cargando tus horas/);
  const fallo = panel({ isPending: false, isError: true, error: new Error("Sin conexión") });
  assert.match(fallo, /role="alert">No se pudieron cargar tus horas: Sin conexión<button>Reintentar/);
  assert.doesNotMatch(fallo, /Total|Todavía no anotaste/);
  assert.match(panel({ isPending: false, isError: false, data: [] }), /Todavía no anotaste horas aquí/);
});

test("gestión ve el total por persona del proyecto y un fallo no se muestra como cero", () => {
  const vista = query => render("components/horas/horas-del-proyecto.tsx", "HorasDelProyecto", { projectId: 9 }, query);
  const html = vista({ isPending: false, isError: false, data: [
    { user_id: 1, user_name: "Ana Pérez", minutes: 150 }, { user_id: 2, user_name: "Luis Soto", minutes: 45 }] });
  assert.match(html, /Ana Pérez<\/td><td>2 h 30 min/);
  assert.match(html, /Luis Soto<\/td><td>45 min/);
  assert.match(html, /Total<\/th><td><strong>3 h 15 min/);
  assert.match(html, /value="2026-12-01"/);
  const fallo = vista({ isPending: false, isError: true, error: new Error("Sin conexión") });
  assert.match(fallo, /Reintentar/);
  assert.doesNotMatch(fallo, /Total|0 min/);
  assert.match(vista({ isPending: false, isError: false, data: [] }), /Nadie anotó horas/);
});
