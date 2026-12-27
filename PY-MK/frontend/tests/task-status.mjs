import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { estados } from "./soporte/estados.mjs";
import { cargarMisTareas } from "./soporte/mis-tareas.mjs";

const require = createRequire(import.meta.url);
const { MutationCache, QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const runtime = require("react/jsx-runtime");

function load(fileName, fixtures = {}) {
  const source = readFileSync(new URL(fileName, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => fixtures[name] ?? estados[name] ?? require(name));
  return exports;
}

const me = { id: 22, role: "collaborator" };
const { QK } = load("../src/lib/query-keys.ts", { "@/lib/auth": { getStoredUser: () => me } });
const other = [QK.tracking(8), QK.portalProjectTasks(8), QK.myGitHubTasks(me.id)];
const session = load("../src/lib/session-expired.ts", { "@/lib/auth": { clearSession() {} } });

function renderTasks(from) {
  let settled, failure;
  const cache = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
    mutationCache: new MutationCache({ onSettled: (_, error) => settled(error) }),
  });
  const task = { id: 123, project_id: 9, assigned_user_id: me.id, title: "Entrega", status: from };
  cache.setQueryData(QK.me(), me);
  cache.setQueryData(QK.myTasks(), [task]);
  cache.setQueryData(QK.portalProjectTasks(9), [task]);
  cache.setQueryData(QK.tracking(9), { tasks_done: Number(from === "done") });
  for (const key of other) cache.setQueryData(key, []);
  // Con la forma real: así la página entera se puede pintar y leer.
  cache.setQueryData(QK.myGitHubTasks(me.id), { issues: [], unavailable_repositories: 0 });

  let select, requested;
  const { default: Page } = cargarMisTareas(load, "../src/", {
    "@/lib/query-keys": { QK },
    "@/lib/github-task-families": load("../src/lib/github-task-families.ts"),
    "@/lib/task-assignees": load("../src/lib/task-assignees.ts"),
    "@/components/horas/anotar-horas": { AnotarHoras: () => null },
    "@/lib/api/projects": { getMyGitHubTasks: async () => ({ issues: [], unavailable_repositories: 0 }) },
    "@/lib/api": {
      getMe: async () => me,
      updateMyTaskStatus: async (id, status) => {
        assert.deepEqual([id, status], [task.id, requested]);
        if (failure) throw failure;
        return { ...task, status };
      },
    },
    "./create-task-dialog": {},
    "@/lib/task-evidence": require("../src/lib/task-evidence.ts"),
    "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => "write" }) },
    "next/navigation": { useSearchParams: () => new URLSearchParams() },
    "@/lib/alerts": { notifyError() {} },
    "@/lib/session-expired": session,
    "react/jsx-runtime": {
      ...runtime,
      jsxs(type, props, key) {
        if (type === "select" && props.value === from) select = props.onChange;
        return runtime.jsxs(type, props, key);
      },
    },
  });
  const html = () => renderToStaticMarkup(React.createElement(QueryClientProvider, { client: cache }, React.createElement(Page)));
  html();
  function change(to, error) {
    requested = to;
    failure = error;
    return new Promise((resolve) => {
      settled = resolve;
      select({ target: { value: to } });
    });
  }
  return { cache, change, html };
}

/** Estado que enseña el desplegable de la tarea, tal como lo pinta la página. */
function shownStatus(html) {
  const select = html.match(/<select aria-label="Estado de la tarea 123[^"]*"[^>]*>(.*?)<\/select>/s)?.[1];
  assert.ok(select, "Falta el desplegable de estado");
  return select.match(/<option value="([a-z_]+)" selected="">/)?.[1];
}

for (const [from, to] of [["in_progress", "done"], ["done", "in_progress"]]) {
  test(`al pasar de ${from} a ${to} se actualizan las tareas y el seguimiento del proyecto`, async () => {
    const { cache, change } = renderTasks(from);
    assert.equal(await change(to), null);
    const progress = await cache.fetchQuery({
      queryKey: QK.tracking(9), queryFn: async () => ({ tasks_done: Number(to === "done") }),
    });
    assert.equal(progress.tasks_done, Number(to === "done"));
    for (const queryKey of [QK.myTasks(), QK.portalProjectTasks(9)]) {
      const tasks = await cache.fetchQuery({ queryKey, queryFn: async () => [{ id: 123, status: to }] });
      assert.equal(tasks[0].status, to);
    }
    for (const key of other) assert.equal(cache.getQueryState(key).isInvalidated, false);
  });
}

test("un cambio rechazado conserva las consultas y permite reintentar", async () => {
  const { cache, change } = renderTasks("pending");
  const failure = new Error("Cambio rechazado");
  assert.equal(await change("done", failure), failure);
  for (const query of cache.getQueryCache().getAll()) assert.equal(query.state.isInvalidated, false);
  assert.equal(await change("done"), null);
  for (const key of [QK.myTasks(), QK.tracking(9), QK.portalProjectTasks(9)]) {
    assert.equal(cache.getQueryState(key).isInvalidated, true);
  }
});

test("si falla el cambio por un corte, la tarea enseña su último estado confirmado", async () => {
  const { cache, change, html } = renderTasks("pending");
  assert.equal(shownStatus(html()), "pending");
  const failure = new Error("Failed to fetch");
  assert.equal(await change("done", failure), failure);
  assert.equal(shownStatus(html()), "pending");
  assert.equal(cache.getQueryState(QK.myTasks()).isInvalidated, false);
});

for (const status of [404, 409]) {
  test(`si el servidor responde ${status} al mover, se vuelve a pedir el estado real de la tarea`, async () => {
    const { cache, change, html } = renderTasks("in_progress");
    const failure = new session.ApiError("La tarea ya está validada.", status);
    assert.equal(await change("done", failure), failure);
    assert.equal(cache.getQueryState(QK.myTasks()).isInvalidated, true);
    for (const key of [QK.tracking(9), QK.portalProjectTasks(9), ...other]) {
      assert.equal(cache.getQueryState(key).isInvalidated, false);
    }
    assert.equal(shownStatus(html()), "in_progress");
    // La nueva consulta trae lo que de verdad hay en el servidor, y eso es lo que se ve.
    cache.setQueryData(QK.myTasks(), [{ id: 123, project_id: 9, assigned_user_id: me.id, title: "Entrega", status: "done" }]);
    assert.equal(shownStatus(html()), "done");
  });
}
