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
const h = React.createElement;

const evento = (extra = {}) => ({
  id: 1, client_id: 3, client_name: "Acme", integration_id: 5, integration_name: "Wazuh central", device_id: null,
  device_hostname: null, source_tool: "wazuh", category: "authentication", severity: "critical", source_ip: "198.51.100.23",
  rule_id: "5712", rule_name: "Fuerza bruta SSH", extra: { attempts: 14 }, is_simulated: true,
  occurred_at: "2026-12-24T03:30:00", ...extra,
});

const resumen = (extra = {}) => ({
  total: 3, simulated: 3, by_day: [{ date: "2026-12-22", count: 0 }, { date: "2026-12-23", count: 3 }],
  top_rules: [{ source_tool: "wazuh", rule_id: "5712", rule_name: "Fuerza bruta SSH", count: 3 }], ...extra,
});

function pantalla(result, { disponible = true, summary = {} } = {}) {
  const states = [];
  let index = 0;
  let consulta;
  let consultaResumen;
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
        if (queryKey[1] === "summary") { consultaResumen = queryKey[2]; return summary; }
        consulta = queryKey[1];
        return { refetch() { controls.reintentado = true; }, ...result };
      },
    },
    "@/components/ui/aviso-simulado": { AvisoSimulado: ({ children }) => h("aside", null, "AVISO ", children) },
    "@/components/ui/empty-state": { EmptyState: ({ title, action }) => {
      if (action) controls[action.label] = action.onClick;
      return h("p", null, title);
    } },
    "@/components/ui/grafico-barras": { GraficoBarras: ({ titulo, descripcion, datos }) => h("figure", null, `${titulo}: ${descripcion}: ${datos.map((d) => `${d.nombre}=${d.valor}`).join(" ")}`) },
    "@/components/ui/pagination": { Pagination: ({ onChange }) => { controls.pagina = onChange; return null; } },
    "@/components/ui/severity": { cveTone: (value) => value },
    "@/components/ui/severity-badge": { SeverityBadge: ({ children }) => h("b", null, children) },
    "@/lib/api": {},
    "@/lib/capsulas": { rutaDisponible: () => disponible },
    "@/lib/labels": { getSeverityLabel: (value) => ({ critical: "Crítica" })[value] ?? value },
    "@/lib/query-keys": { QK: { clients: () => ["clients"], securityEvents: (f) => ["security-events", f], securityEventSummary: (f) => ["security-events", "summary", f] } },
  };
  const file = "app/(admin)/dashboard/integrations/eventos/page.tsx";
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? estados[name] ?? require(name), exports);
  const draw = () => { index = 0; return renderToStaticMarkup(h(exports.default)); };
  return { html: draw(), draw, controls, consulta: () => consulta, consultaResumen: () => consultaResumen };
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
  assert.match(html, /href="\/dashboard\/devices\?buscar=srv-01">srv-01/);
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

test("El resumen enseña los días y las reglas del mismo periodo que se filtra", () => {
  const p = pantalla({ data: { items: [evento()], total: 1 } }, { summary: { data: resumen() } });
  assert.match(p.html, /Eventos por día: Últimos 30 días, con los filtros de arriba: 22\/12=0 23\/12=3/);
  assert.match(p.html, /Fuerza bruta SSH<span[^>]*>Wazuh · regla 5712/);
  assert.equal(p.consultaResumen().days, "30");
  assert.equal(p.consulta().days, "");
  p.controls.Periodo("1");
  const hoy = p.draw();
  assert.equal(p.consultaResumen().days, "1");
  assert.doesNotMatch(hoy, /Eventos por día/);
  assert.match(hoy, /Hoy, con los filtros de arriba/);
});

test("Avisa si hay simulados en el periodo aunque no estén en la página", () => {
  const real = { data: { items: [evento({ is_simulated: false })], total: 60 } };
  assert.match(pantalla(real, { summary: { data: resumen() } }).html, /AVISO/);
  assert.doesNotMatch(pantalla(real, { summary: { data: resumen({ simulated: 0 }) } }).html, /AVISO/);
});

test("Si falla el resumen, la lista sigue", () => {
  const { html } = pantalla({ data: { items: [evento()], total: 1 } }, { summary: { isError: true } });
  assert.match(html, /No se pudo cargar el resumen/);
  assert.match(html, /1 evento</);
});
