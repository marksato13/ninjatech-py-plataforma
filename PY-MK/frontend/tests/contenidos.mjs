import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const h = React.createElement;
const root = new URL("../", import.meta.url);

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`src/${file}`, root), "utf8"), {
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

const inventory = load("lib/contenidos-publicos.ts");
const entries = [...inventory.EDITABLES, ...inventory.EN_CODIGO];
const all = ["/dashboard/contenidos", "/dashboard/services", "/dashboard/settings"];

function page({ role = "super_admin", menuRole = role, staff = all, blocked = [], colabora = false, query } = {}) {
  const Page = load("app/(admin)/dashboard/contenidos/page.tsx", {
    "next/link": (props) => h("a", props),
    "@tanstack/react-query": {
      useQuery: () => query ?? { data: { role: menuRole, staff, blocked }, isError: false },
    },
    "@/components/ui/button": { Button: ({ children }) => h("button", null, children) },
    "@/components/ui/skeleton": { Skeleton: ({ label }) => h("span", null, label) },
    "@/lib/api": {},
    "@/lib/auth": { getStoredUser: () => ({ role }) },
    "@/lib/capsulas": { capsulaActiva: () => colabora },
    "@/lib/contenidos-publicos": inventory,
    "@/lib/query-keys": { QK: { navMe: () => ["nav"] } },
  }).default;
  const html = renderToStaticMarkup(h(Page));
  return { html, editors: [...html.matchAll(/href="(\/dashboard[^"]*)"/g)].map((match) => match[1]) };
}

test("Cada página pública figura en el inventario y ningún destino es inventado", () => {
  const folder = new URL("src/app/(public)/", root);
  // Pantallas de acceso: no publican contenido editorial.
  const access = ["/login", "/clave", "/recuperar"];
  const routes = ["/", ...readdirSync(folder, { withFileTypes: true })
    .filter((item) => item.isDirectory()).map((item) => `/${item.name}`)].filter((path) => !access.includes(path));
  const listed = new Set(entries.flatMap((item) => item.paginas));
  assert.deepEqual([...listed].sort(), routes.sort());
});

test("Los archivos y las pantallas de edición existen, sin identificadores repetidos", () => {
  assert.equal(new Set(entries.map((item) => item.id)).size, entries.length);
  for (const { archivo } of inventory.EN_CODIGO) assert.ok(existsSync(new URL(archivo, root)), archivo);
  for (const { editor } of inventory.EDITABLES) {
    const [path] = editor.href.split("#");
    assert.ok(existsSync(new URL(`src/app/(admin)${path}/page.tsx`, root)), path);
  }
});

test("Cada perfil recibe solo los editores que la API le deja usar", () => {
  assert.deepEqual(page().editors, inventory.EDITABLES.map((item) => item.editor.href));
  const admin = page({ role: "admin" });
  assert.deepEqual(admin.editors, ["/dashboard/services"]);
  assert.equal(admin.html.match(/Sin acceso con tu perfil/g).length, 2);
});

test("Un menú bloqueado u oculto retira su editor", () => {
  assert.deepEqual(page({ role: "admin", blocked: ["/dashboard/services"] }).editors, []);
  assert.deepEqual(page({ staff: ["/dashboard/contenidos", "/dashboard/settings"] }).editors, ["/dashboard/settings/menus"]);
});

test("Sin permiso, con menú de otra sesión, cargando o con error no se muestra el inventario", () => {
  for (const options of [
    { role: "collaborator" }, { role: "client" }, { role: "partner" }, { menuRole: "admin" },
    { staff: [] }, { staff: null }, { blocked: ["/dashboard/contenidos"] },
    { query: { isError: false } }, { query: { isError: true } },
  ]) assert.doesNotMatch(page(options).html, /<table/);
  assert.match(page({ query: { isError: true } }).html, /Reintentar/);
  assert.match(page({ query: { isError: false } }).html, /Cargando contenidos/);
});

test("Colabora apagada no ofrece un enlace que responde 404", () => {
  assert.doesNotMatch(page().html, /href="\/colabora"/);
  assert.match(page().html, /Página desactivada/);
  assert.match(page({ colabora: true }).html, /href="\/colabora"/);
});