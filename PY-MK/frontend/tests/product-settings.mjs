import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const query = require("@tanstack/react-query");
const forms = require("react-hook-form");
const settings = "app/(admin)/dashboard/settings/";
const user = { id: 77, role: "admin" };
const mocks = { "@/lib/auth": { getStoredUser: () => user } };
const source = new Map();

function load(file, fixtures, createElement = React.createElement) {
  if (!source.has(file)) {
    const code = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(code, {
      fileName: file,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React, jsxFactory: "createElement", esModuleInterop: true },
    });
    source.set(file, compileFunction(outputText, ["exports", "require", "createElement", "React"]));
  }
  const exports = {};
  source.get(file)(exports, name => fixtures[name] ?? estados[name] ?? require(name), createElement, React);
  return exports;
}

const { QK } = load("lib/query-keys.ts", mocks);
const current = {
  id: 31, name: "Producto anterior", slug: "producto-anterior", summary: "Texto inicial",
  area_id: 8, is_active: false,
};
const areas = [
  { id: 8, name: "Área vigente", is_active: true },
  { id: 9, name: "Área retirada", is_active: false },
];

function panel({ editor = null, role = "admin", navRole = role, blocked = false, visible = true,
  areaList = areas, products = [current], failure = false, draft, failedQuery } = {}) {
  const client = new query.QueryClient({ defaultOptions: { queries: { retry: false } } });
  const path = "/dashboard/settings";
  client.setQueryData(QK.navMe(), { role: navRole, staff: visible ? [path] : [], blocked: blocked ? [path] : [] });
  client.setQueryData(QK.areas(), areaList);
  client.setQueryData(QK.products(), []);
  client.setQueryData(QK.projectsPage(), { products: [current] });
  if (products !== null) client.setQueryData(QK.productsManagement(), products);
  if (failedQuery) client.getQueryCache().find({ queryKey: failedQuery }).setState({
    status: "error", error: new Error("Falló la actualización"),
  });

  const calls = [], messages = [], enabled = [], toggles = [];
  const api = load("lib/api/projects.ts", { "./client": {
    async request(route, options) {
      calls.push([route, options.method, JSON.parse(options.body)]);
      if (failure) throw new Error("Ya existe ese producto.");
      return current;
    },
  } });
  let form, submit, mutation, toggle;
  const { ProductSettings } = load(settings + "product-settings.tsx", {
    react: { ...React, useState: initial => React.useState(initial === null ? editor : initial) },
    "@/lib/api": { getMisMenus: async () => ({}) },
    "@/lib/api/projects": api,
    "@/lib/query-keys": { QK },
    "@/lib/alerts": {
      notifySuccess: title => messages.push(title),
      notifyError: (_title, detail) => messages.push(detail),
    },
    "@/components/ui/modal": { Modal: ({ children }) => children },
    "@tanstack/react-query": {
      ...query,
      useQuery(options) {
        if (options.enabled !== false) enabled.push(options.queryKey);
        return new query.QueryObserver(client, options).getCurrentResult();
      },
      useMutation(options) {
        const observer = new query.MutationObserver(client, options);
        return { mutate: input => { mutation = observer.mutate(input); } };
      },
    },
    "react-hook-form": {
      useWatch: forms.useWatch,
      useForm(options) {
        form = forms.useForm({ ...options, defaultValues: { ...options.defaultValues, ...draft } });
        return { ...form, formState: { isDirty: true, errors: {} } };
      },
    },
  }, (type, props, ...children) => {
    if (type === "form") submit = props.onSubmit;
    if (type === "button" && props["aria-label"] === "Activar " + current.name) toggle = props.onClick;
    return React.createElement(type, props, ...children);
  });
  const html = renderToStaticMarkup(React.createElement(query.QueryClientProvider, { client },
    React.createElement(ProductSettings, { role, toggling: false, onToggle: (...args) => toggles.push(args) })));
  return {
    html, enabled, calls, messages, client, toggle, toggles,
    async send(values) {
      mutation = undefined;
      for (const [key, value] of Object.entries(values)) form.setValue(key, value);
      await submit();
      return mutation;
    },
  };
}

test("Productos solo muestra datos para administradores con el menú habilitado y el rol vigente", () => {
  for (const options of [{ role: "collaborator" }, { role: "client" }, { blocked: true },
    { visible: false }, { navRole: "super_admin" }]) {
    const { html, enabled } = panel(options);
    assert.doesNotMatch(html, /Producto anterior|Nuevo producto|Activar/);
    assert.ok(!enabled.some(key => key[0] === "products"));
  }
  for (const role of ["admin", "super_admin"]) {
    const ui = panel({ role });
    assert.match(ui.html, /Nuevo producto/);
    assert.match(ui.html, /Editar Producto anterior/);
    assert.match(ui.html, /Inactivo/);
    ui.toggle();
    assert.deepEqual(ui.toggles, [[31, "Producto anterior", false]]);
  }
  assert.match(panel({ products: null }).html, /Cargando productos/);
  assert.match(panel({ products: [] }).html, /Aún no hay productos/);
});

test("El alta valida nombre, área y resumen y actualiza gestión y selectores", async () => {
  const ui = panel({ editor: "new" });
  assert.match(ui.html, /Área vigente/);
  assert.doesNotMatch(ui.html, /Área retirada/);
  for (const values of [{ name: " " }, { name: " a " }, { name: "a".repeat(141) },
    { area: "9" }, { area: "0" }, { summary: "a".repeat(256) }]) {
    await ui.send({ name: "Válido", area: "", summary: "", ...values });
  }
  assert.equal(ui.calls.length, 0);
  await ui.send({ name: "  Producto nuevo ", area: "8", summary: "   " });
  assert.deepEqual(ui.calls, [["/products", "POST", { name: "Producto nuevo", area_id: 8, summary: null }]]);
  assert.deepEqual(ui.messages, ["Producto creado"]);
  assert.equal(ui.client.getQueryState(QK.products()).isInvalidated, true);
  assert.equal(ui.client.getQueryState(["projects", "pagina"]).isInvalidated, true);
  assert.equal(ui.client.getQueryState(QK.productsManagement()).isInvalidated, true);
});

test("La edición parcial conserva el identificador, el estado y el área retirada", async () => {
  const ui = panel({ editor: current, areaList: [] });
  assert.match(ui.html, /producto-anterior/);
  assert.match(ui.html, /Área actual no disponible/);
  await ui.send({ name: " Producto anterior " });
  assert.deepEqual(ui.calls, []);
  await ui.send({ name: " Renombrado " });
  assert.deepEqual(ui.calls, [["/products/31", "PATCH", { name: "Renombrado" }]]);
  assert.equal(ui.client.getQueryState(QK.projectsPage()).isInvalidated, true);
  assert.deepEqual(ui.messages, ["Producto actualizado"]);
});

test("La edición permite retirar el área y el resumen explícitamente", async () => {
  const ui = panel({ editor: current });
  await ui.send({ area: "", summary: "" });
  assert.deepEqual(ui.calls, [["/products/31", "PATCH", { area_id: null, summary: null }]]);
});

test("El área elegida que acaba de retirarse sigue visible hasta que se la cambie explícitamente", async () => {
  const ui = panel({ editor: current, draft: { area: "9" } });
  assert.match(ui.html, /<option value="9"[^>]*selected[^>]*>Área elegida no disponible/);
  assert.match(ui.html, /El área elegida ya no está disponible/);
  assert.match(ui.html, /type="submit" disabled/);
  await ui.send({ name: "Edición", area: "9" });
  assert.deepEqual(ui.calls, []);
  await ui.send({ area: "" });
  assert.deepEqual(ui.calls, [["/products/31", "PATCH", { name: "Edición", area_id: null }]]);
});

test("Un error de actualización permite reintentar dentro del editor sin descartar el borrador", async () => {
  const draft = { name: "Nombre pendiente", summary: "Resumen pendiente", area: "8" };
  for (const [failedQuery, button] of [
    [QK.productsManagement(), "Reintentar productos"], [QK.areas(), "Reintentar áreas"],
  ]) {
    const ui = panel({ editor: current, draft, failedQuery });
    assert.ok(ui.html.includes(button));
    assert.match(ui.html, /id="product-name"/);
    assert.match(ui.html, /<option value="8"[^>]*selected/);
    if (button === "Reintentar productos") {
      await ui.send({ name: draft.name });
      assert.deepEqual(ui.calls, []);
    } else {
      await ui.send({ name: draft.name });
      assert.deepEqual(ui.calls, [["/products/31", "PATCH", { name: draft.name, summary: draft.summary }]]);
    }
  }
});

test("Un duplicado no invalida el catálogo ni simula éxito", async () => {
  const ui = panel({ editor: "new", failure: true });
  await assert.rejects(ui.send({ name: "Duplicado" }), /Ya existe/);
  assert.deepEqual(ui.messages, ["Ya existe ese producto."]);
  assert.equal(ui.client.getQueryState(QK.productsManagement()).isInvalidated, false);
});

test("Desactivar un producto en uso exige consultar sus dependencias y confirmar", async () => {
  const calls = [];
  const api = load("lib/api/projects.ts", { "./client": {
    async request(path, options) {
      calls.push([path, options?.method ?? "GET", options && JSON.parse(options.body)]);
      return { in_use_by: 3 };
    },
  } });
  let toggle, confirmed = false, update;
  const client = new query.QueryClient();
  client.setQueryData(QK.projectsPage(), { products: [current] });
  const Page = load(settings + "page.tsx", {
    ...mocks,
    react: { ...React, useState: initial => React.useState(initial === "project-types" ? "products" : initial) },
    "next/link": { default: "a", __esModule: true },
    "@/lib/api": {}, "@/lib/api/projects": api, "@/lib/role-utils": {},
    "@/lib/query-keys": { QK },
    "@/lib/alerts": {
      confirmDelete: async ({ text }) => { assert.match(text, /3 registro/); return confirmed; },
      notifySuccess: () => {},
    },
    "./product-settings": { ProductSettings: ({ onToggle }) => { toggle = onToggle; return null; } },
    "./alert-threshold-settings": { AlertThresholdSettings: () => null },
    "@tanstack/react-query": {
      ...query, useMutation: options => ({
        mutate(input) { update = options.mutationFn(input).then(data => options.onSuccess(data, input)); },
      }),
    },
  }).default;
  renderToStaticMarkup(React.createElement(query.QueryClientProvider,
    { client }, React.createElement(Page)));
  await toggle(31, current.name, true);
  assert.deepEqual(calls, [["/products/31/usage", "GET", undefined]]);
  confirmed = true;
  await toggle(31, current.name, true);
  await update;
  assert.equal(client.getQueryState(QK.projectsPage()).isInvalidated, true);
  assert.deepEqual(calls.slice(1), [
    ["/products/31/usage", "GET", undefined],
    ["/products/31", "PUT", { is_active: false, confirm_deactivation: true }],
  ]);
});
