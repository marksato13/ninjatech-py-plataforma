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
const settings = "../src/app/(admin)/dashboard/settings/";

function load(file, fixtures, createElement = React.createElement) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React, jsxFactory: "createElement", esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require", "createElement"])(
    exports, (name) => fixtures[name] ?? estados[name] ?? require(name), createElement);
  return exports;
}

const { QK } = load("../src/lib/query-keys.ts", { "@/lib/auth": {} });
const initial = { overdue_days: 7, no_review_days: 30 };
const limits = { overdue_days: 1, no_review_days: 3650 };
const key = QK.alertThresholds(42);

test("la pestaña se abre solo para administradores y no monta el formulario al consultar catálogos", () => {
  let user, tab;
  const Page = load(settings + "page.tsx", {
    react: { ...React, useState: (value) => React.useState(value === "project-types" ? tab : value) },
    "next/link": { default: "a", __esModule: true },
    "@/lib/auth": { getStoredUser: () => user },
    "@/lib/api": {}, "@/lib/api/projects": { getProductsForManagement: async () => [] },
    "@/lib/alerts": {}, "@/lib/role-utils": {},
    "@/lib/query-keys": { QK },
    "./product-settings": { ProductSettings: () => null },
    "./alert-threshold-settings": { AlertThresholdSettings: ({ userId }) => "Formulario " + userId },
  }).default;
  const render = () => renderToStaticMarkup(React.createElement(query.QueryClientProvider,
    { client: new query.QueryClient() }, React.createElement(Page)));
  for (const role of ["admin", "super_admin"]) {
    user = { id: 42, role };
    tab = "project-types";
    const catalog = render();
    assert.match(catalog, /Umbrales de alerta/);
    assert.doesNotMatch(catalog, /Formulario 42/);
    tab = "thresholds";
    const thresholds = render();
    assert.match(thresholds, /Formulario 42/);
    assert.doesNotMatch(thresholds, /> Nuevo</);
  }
  for (user of [null, { id: 8, role: "collaborator" }, { id: 9, role: "client" }]) {
    const denied = render();
    assert.match(denied, /No tienes permisos/);
    assert.doesNotMatch(denied, /Umbrales de alerta|Formulario/);
  }
});

function panel(request) {
  const client = new query.QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api = load("../src/lib/api/alerts.ts", { "./client": { request } });
  const messages = [];
  let form, submit, result;
  // El render estático no ejecuta efectos. Los observadores reales leen la caché
  // y el formulario se marca como editado para simular el envío desde el teclado.
  const { AlertThresholdSettings } = load(settings + "alert-threshold-settings.tsx", {
    "@/lib/auth": { getStoredUser: () => ({ id: 42 }) },
    "@/lib/api/alerts": api,
    "@/lib/query-keys": { QK },
    "@/lib/alerts": { notifyError: () => messages.push("error"), notifySuccess: () => messages.push("ok") },
    "@tanstack/react-query": {
      ...query,
      useQuery: (options) => new query.QueryObserver(client, options).getCurrentResult(),
      useMutation(options) {
        const observer = new query.MutationObserver(client, options);
        return { mutate: (input) => { result = observer.mutate(input); } };
      },
    },
    "react-hook-form": {
      useForm(options) {
        form = forms.useForm(options);
        return { ...form, formState: { isDirty: true, errors: {} } };
      },
    },
  }, (type, props, ...children) => {
    if (type === "form") submit = props.onSubmit;
    return React.createElement(type, props, ...children);
  });
  return {
    client, messages,
    read: () => client.fetchQuery({ queryKey: key, queryFn: api.getAlertThresholds }),
    render: () => renderToStaticMarkup(React.createElement(query.QueryClientProvider, { client },
      React.createElement(AlertThresholdSettings, { userId: 42 }))),
    async send(overdue, review) {
      form.setValue("overdue_days", overdue);
      form.setValue("no_review_days", review);
      await submit();
      return result;
    },
  };
}

test("la carga y las respuestas incompletas no ofrecen guardar valores inventados", async () => {
  const ui = panel(async () => ({ overdue_days: 4 }));
  assert.match(ui.render(), /Cargando umbrales/);
  await assert.rejects(ui.read());
  assert.match(ui.render(), /Reintentar/);
  assert.doesNotMatch(ui.render(), /<input|Guardar umbrales/);
});

test("valida ambos plazos, envía solo dos enteros y actualiza las alertas generales y por cliente", async () => {
  const calls = [];
  const ui = panel(async (path, options) => {
    calls.push([path, options?.method ?? "GET", options?.body && JSON.parse(options.body)]);
    return options ? limits : initial;
  });
  await ui.read();
  const other = QK.alertThresholds(73);
  const lists = [QK.alerts(), QK.alerts(11)];
  for (const queryKey of [...lists, other]) ui.client.setQueryData(queryKey, []);
  assert.match(ui.render(), /Guardar umbrales/);
  for (const value of ["", "0", "-5", "2.5", "1e2", "3651"]) {
    await ui.send(value, "30");
    await ui.send("7", value);
  }
  assert.equal(calls.length, 1);
  await ui.send("1", "3650");
  assert.deepEqual(calls, [["/alerts/thresholds", "GET", undefined], ["/alerts/thresholds", "PUT", limits]]);
  assert.deepEqual(ui.client.getQueryData(key), limits);
  assert.equal(ui.client.getQueryState(key).isInvalidated, false);
  assert.equal(ui.client.getQueryState(other).isInvalidated, false);
  for (const queryKey of lists) assert.equal(ui.client.getQueryState(queryKey).isInvalidated, true);
  assert.deepEqual(ui.messages, ["ok"]);
});

test("un guardado rechazado conserva los plazos confirmados y permite reintentar", async () => {
  let failed = false;
  const ui = panel(async (_path, options) => {
    if (!options) return initial;
    if (failed) return limits;
    failed = true;
    throw new Error("Fallo simulado");
  });
  ui.client.setQueryData(QK.alerts(), []);
  await ui.read();
  ui.render();
  await assert.rejects(ui.send("1", "3650"), /Fallo simulado/);
  assert.deepEqual(ui.client.getQueryData(key), initial);
  assert.equal(ui.client.getQueryState(QK.alerts()).isInvalidated, false);
  await ui.send("1", "3650");
  assert.deepEqual(ui.messages, ["error", "ok"]);
  assert.deepEqual(ui.client.getQueryData(key), limits);
});
