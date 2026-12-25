import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function load(file, fixtures = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? require(name), exports);
  return exports;
}

const carpeta = "app/(admin)/dashboard/cobros/";
const hoy = "2026-12-25";
const cobros = load(carpeta + "cobros.ts");
const etiquetas = { ...load("components/ordenes/etiquetas.ts"), diaDeLima: (d = 0) => (d ? "2027-01-24" : hoy) };
const base = { project_id: 3, project_name: "Web nueva", client_id: 7, client_name: "Zeta", line_id: null, currency: "PEN",
  status: "pending", overdue: false, note: null, paid_at: null, due_date: null };
const lista = [
  { ...base, id: 1, title: "Vencida", amount: "100.10", due_date: "2026-12-20", overdue: true },
  { ...base, id: 2, title: "De hoy", amount: "200.20", due_date: hoy, status: "invoiced", client_id: 8, client_name: "Alfa", line_id: 2 },
  { ...base, id: 3, title: "Lejana", amount: "50.00", due_date: "2027-03-01", currency: "USD" },
  { ...base, id: 4, title: "Abierta", amount: "10.00", client_id: null, client_name: null },
  { ...base, id: 5, title: "Pago antiguo", amount: "1000.00", status: "paid", paid_at: "2026-10-01T10:00:00" },
  { ...base, id: 6, title: "Pago reciente", amount: "500.00", status: "paid", paid_at: "2026-12-01T10:00:00" },
];

function render({ url = "", datos = lista, isError = false, clientes = true, enModo = () => true, modo = "todo" } = {}) {
  const Page = load(carpeta + "page.tsx", {
    "next/link": ({ href, children }) => React.createElement("a", { href }, children),
    "next/navigation": { useRouter: () => ({}), useSearchParams: () => new URLSearchParams(url) },
    "@tanstack/react-query": { useQuery: () => ({ data: isError || !datos ? undefined : { milestones: datos }, isError }) },
    "@/components/commercial/access": { useCommercialAccess: () => ({ canRead: () => clientes }) },
    "@/components/dashboard/chip-linea": { AvisoModo: ({ visibles, total }) => (modo === "todo" ? null : `${visibles} de ${total}`) },
    "@/components/ninja-dev/etiquetas": load("components/ninja-dev/etiquetas.ts"),
    "@/components/ordenes/etiquetas": etiquetas,
    "@/components/tracking/hitos-de-pago": { ESTADO_PAGO: {
      pending: { label: "Pendiente", cls: "" }, invoiced: { label: "Facturado", cls: "" }, paid: { label: "Pagado", cls: "" } } },
    "@/lib/api": {}, "@/lib/query-keys": { QK: { cobros: () => [] } },
    "@/lib/hooks/use-lineas": { useLineas: () => ({ modo, enModo }) },
    "./cobros": cobros, "./cobros.module.css": {},
  }).default;
  const html = renderToStaticMarkup(React.createElement(Page));
  const texto = html.replace(/<[^>]+>/g, " ").replace(/\u00a0/g, " ").replace(/\s+/g, " ");
  return { html, texto, titulos: lista.map((c) => c.title).filter((t) => html.includes(`>${t}<`)) };
}

test("Abre con todo lo que falta cobrar, sin sumar soles con dólares", () => {
  const { texto, titulos } = render();
  assert.deepEqual(titulos, ["Vencida", "De hoy", "Lejana", "Abierta"]);
  assert.match(texto, /Por cobrar S\/ 310\.30 USD 50\.00 4 pagos/);
  assert.match(texto, /Vencido S\/ 100\.10 1 pago /);
  assert.match(texto, /Vence en 30 días S\/ 200\.20 1 pago /);
  assert.match(texto, /Pagado S\/ 1,500\.00 2 pagos/);
  assert.match(texto, /Venció hace 5 días/);
  assert.match(texto, /Vence hoy/);
});

test("Cada vista de la dirección muestra solo lo suyo", () => {
  assert.deepEqual(render({ url: "ver=vencidos" }).titulos, ["Vencida"]);
  assert.deepEqual(render({ url: "ver=proximos" }).titulos, ["De hoy"]);
  assert.deepEqual(render({ url: "ver=sin-fecha" }).titulos, ["Abierta"]);
  const { texto } = render({ url: "ver=pagados&estado=pending" });
  assert.ok(texto.indexOf("Pago reciente") < texto.indexOf("Pago antiguo"));
  assert.equal(render({ url: "ver=otra" }).titulos.length, 4);
});

test("La fecha de pago es el día de Lima, sin hora", () => {
  assert.equal(cobros.diaDePago("2026-12-02T03:00:00"), "2026-12-01");
  assert.doesNotMatch(render({ url: "ver=pagados" }).texto, /a\. m\.|p\. m\./);
});

test("Cliente y estado filtran la lista y los importes", () => {
  const uno = render({ url: "cliente=8" });
  assert.deepEqual(uno.titulos, ["De hoy"]);
  assert.match(uno.texto, /Por cobrar S\/ 200\.20 1 pago /);
  assert.deepEqual(render({ url: "cliente=0" }).titulos, ["Abierta"]);
  assert.deepEqual(render({ url: "estado=invoiced" }).titulos, ["De hoy"]);
  assert.match(render({ url: "cliente=7&estado=invoiced" }).texto, /Ningún pago con estos filtros/);
  assert.match(uno.html, /Alfa.*Sin cliente.*Zeta/);
});

test("La línea elegida en la cabecera también limita los importes", () => {
  const { texto, titulos } = render({ modo: "sec", enModo: (id) => id !== 2 });
  assert.ok(!titulos.includes("De hoy"));
  assert.match(texto, /5 de 6/);
  assert.match(texto, /Por cobrar S\/ 110\.10/);
});

test("Sin acceso a Clientes el nombre no enlaza a la ficha", () => {
  assert.match(render().html, /href="\/dashboard\/clients\/7\?vista=payments"/);
  const { html } = render({ clientes: false });
  assert.doesNotMatch(html, /dashboard\/clients/);
  assert.match(html, /Zeta/);
});

test("Carga, error y falta de pagos se distinguen", () => {
  assert.match(render({ datos: null }).texto, /Cargando cobros/);
  assert.match(render({ isError: true }).texto, /No se pudieron cargar los cobros.*Reintentar/);
  assert.match(render({ datos: [] }).texto, /Todavía no hay pagos registrados/);
});
