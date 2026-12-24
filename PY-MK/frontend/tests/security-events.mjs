import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const h = React.createElement;

const evento = (extra = {}) => ({
  id: 1, client_id: 3, client_name: "Acme", integration_id: 5, integration_name: "Wazuh central", device_id: null,
  device_hostname: null, source_tool: "wazuh", category: "authentication", severity: "critical", source_ip: "198.51.100.23",
  rule_id: "5712", rule_name: "Fuerza bruta SSH", extra: { attempts: 14 }, is_simulated: true,
  occurred_at: "2026-12-24T03:30:00", ...extra,
});

function pantalla(result, { disponible = true } = {}) {
  const states = [];
  let index = 0;
  let consulta;
  const controls = {};
  const runtime = require("react/jsx-runtime");
  const wrap = (make) => (type, props, key) => {
    if (type === "label") {
      const [titulo, select] = props.children;
      controls[titulo.props.children] = (value) => select.props.onChange({ target: { value } });
    }
    if (type === "button") controls[props.children] = props.onClick;
    return make(type, props, key);
  };
  const fixtures = {
    react: { ...React, useState(initial) {
      const i = index++;
      if (!(i in states)) states[i] = initial;
      return [states[i], (value) => { states[i] = value; }];
    } },
    "react/jsx-runtime": { ...runtime, jsx: wrap(runtime.jsx), jsxs: wrap(runtime.jsxs) },
    "next/link": { __esModule: true, default: ({ children, href }) => h("a", { href }, children) },
    "next/navigation": { notFound() { throw new Error("404"); } },
    "@tanstack/react-query": {
      keepPreviousData: Symbol("previa"),
      useQuery: ({ queryKey }) => {
        if (queryKey[0] === "clients") return { data: [{ id: 3, company_name: "Acme" }] };
        consulta = queryKey[1];
        return { refetch() { controls.reintentado = true; }, ...result };
      },
    },
    "@/components/ui/aviso-simulado": { AvisoSimulado: ({ children }) => h("aside", null, "AVISO ", children) },
    "@/components/ui/empty-state": { EmptyState: ({ title, action }) => {
      if (action) controls[action.label] = action.onClick;
      return h("p", null, title);
    } },
    "@/components/ui/pagination": { Pagination: ({ onChange }) => { controls.pagina = onChange; return null; } },
    "@/components/ui/severity": { cveTone: (value) => value },
    "@/components/ui/severity-badge": { SeverityBadge: ({ children }) => h("b", null, children) },
    "@/lib/api": {},
    "@/lib/capsulas": { rutaDisponible: () => disponible },
    "@/lib/labels": { getSeverityLabel: (value) => ({ critical: "Crítica" })[value] ?? value },
    "@/lib/query-keys": { QK: { clients: () => ["clients"], securityEvents: (f) => ["security-events", f] } },
  };
  const file = "app/(admin)/dashboard/integrations/eventos/page.tsx";
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? require(name), exports);
  const draw = () => { index = 0; return renderToStaticMarkup(h(exports.default)); };
  return { html: draw(), draw, controls, consulta: () => consulta };
}

test("Un evento simulado se avisa arriba y en su fila, con la hora de Lima", () => {
  const { html } = pantalla({ data: { items: [evento()], total: 1 } });
  assert.match(html, /AVISO/);
  assert.match(html, /Acceso · Wazuh · Dato de ejemplo/);
  assert.match(html, /1 evento</);
  assert.match(html, /dateTime="2026-12-24T03:30:00Z"[^>]*>23\/12\/26,? 22:30</);
  assert.match(html, /attempts<\/dt><dd[^>]*>14</);
  assert.match(html, /Sin equipo relacionado/);
});

test("Un evento real no lleva aviso y enlaza su equipo", () => {
  const { html } = pantalla({ data: { items: [evento({ is_simulated: false, device_id: 9, device_hostname: "srv-01" })], total: 1 } });
  assert.doesNotMatch(html, /AVISO|Dato de ejemplo/);
  assert.match(html, /href="\/dashboard\/devices\/9">srv-01/);
});

test("Filtrar vuelve a la primera página", () => {
  const p = pantalla({ data: { items: [evento()], total: 60 } });
  p.controls.pagina(3);
  p.draw();
  assert.equal(p.consulta().offset, 50);
  p.controls.Gravedad("critical");
  p.draw();
  assert.deepEqual([p.consulta().severity, p.consulta().offset], ["critical", 0]);
});

test("Vacío, sin resultados y error se distinguen", () => {
  const vacio = pantalla({ data: { items: [], total: 0 } });
  assert.match(vacio.html, /Todavía no hay eventos/);
  vacio.controls.Cliente("3");
  assert.match(vacio.draw(), /Ningún evento con estos filtros/);
  vacio.controls["Quitar filtros"]();
  assert.match(vacio.draw(), /Todavía no hay eventos/);
  const error = pantalla({ isError: true });
  assert.match(error.html, /No significa que no haya ninguno|no significa que no haya ninguno/);
  assert.doesNotMatch(error.html, /Todavía no hay eventos/);
  error.controls.Reintentar();
  assert.equal(error.controls.reintentado, true);
});

test("Con la cápsula apagada la pantalla no existe", () => {
  assert.throws(() => pantalla({ data: { items: [], total: 0 } }, { disponible: false }), /404/);
});
