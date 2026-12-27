import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { estados } from "./soporte/estados.mjs";
import { cargarSeguimiento } from "./soporte/seguimiento.mjs";
import { cargarMisTareas } from "./soporte/mis-tareas.mjs";

const require = createRequire(import.meta.url);
const { MutationCache, QueryClient, QueryClientProvider, QueryObserver } = require("@tanstack/react-query");
const title = "Entrega del buzón";
const tasks = [123, 124].map((id) => ({ id, title, project_id: 9, assigned_user_id: 22, status: "pending" }));

function load(file, fixtures, createElement = React.createElement) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React, jsxFactory: "createElement", esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require", "createElement", "React"])(
    exports, (name) => fixtures[name] ?? estados[name] ?? require(name), createElement, React);
  return exports;
}

const { QK } = load("../src/lib/query-keys.ts", { "@/lib/auth": { getStoredUser: () => ({ id: 22 }) } });

function render(client, component, props) {
  return renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
    React.createElement(component, props)));
}

function textContent(html) {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function checkReferences(client, component, props) {
  const text = textContent(render(client, component, props));
  assert.deepEqual(text.match(/Tarea #\d+ Entrega del buzón/g), ["Tarea #123 " + title, "Tarea #124 " + title]);
}

// Las consultas de esta vista se satisfacen desde la caché de cada caso.
const unexpectedQuery = () => assert.fail("La prueba de renderizado no debe hacer consultas");
const tasksFixtures = {
  "@/lib/task-evidence": require("../src/lib/task-evidence.ts"),
  "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => "write" }) },
  "next/navigation": { useSearchParams: () => new URLSearchParams() },
  "@/lib/query-keys": { QK }, "@/lib/alerts": {}, "./create-task-dialog": {},
  "@/lib/api": { getMe: unexpectedQuery, getProjectTasks: unexpectedQuery },
  "@/lib/api/projects": { getMyGitHubTasks: unexpectedQuery },
  "@/lib/task-assignees": require("../src/lib/task-assignees.ts"),
  "@/components/horas/anotar-horas": { AnotarHoras: () => null },
  "@/lib/github-task-families": require("../src/lib/github-task-families.ts"),
};
const { default: GitHubTasksPage } = cargarMisTareas(load, "../src/", tasksFixtures);

function githubIssue(number, milestone, status = "pending") {
  return {
    repository_id: 9, number, title, project_id: 9, project_name: "Piloto",
    status, milestone, branch: null, url: `https://github.com/acme/web/issues/${number}`,
  };
}

test("Mis tareas identifica el repositorio en cada enlace aunque los issues coincidan", () => {
  const client = new QueryClient();
  const me = { id: 22, role: "collaborator" };
  const issues = ["acme/web", "otro/web", "acme/api"].map((name, index) => ({
    repository_id: index + 1, number: 44, title, project_id: 9, project_name: "Piloto",
    status: "pending", milestone: "Entrega", branch: "feature/44-entrega",
    url: `https://github.com/${name}/issues/44`,
  }));
  client.setQueryData(QK.me(), me);
  client.setQueryData(QK.myTasks(), []);
  client.setQueryData(QK.myGitHubTasks(me.id), { issues, unavailable_repositories: 0 });
  const html = render(client, GitHubTasksPage);
  const links = [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)];
  assert.deepEqual(links.map(([, href, label]) => [href, textContent(label)]), [
    [issues[0].url, "acme/web#44 " + title],
    [issues[1].url, "otro/web#44 " + title],
    [issues[2].url, "acme/api#44 " + title],
  ]);
  const selector = html.match(/<select aria-label="Repositorio de GitHub"[^>]*>(.*?)<\/select>/s)?.[1];
  assert.ok(selector);
  assert.equal(textContent(selector), "Todos los repositorios acme/web otro/web acme/api");
  client.setQueryData(QK.myGitHubTasks(me.id), { issues: issues.slice(0, 1), unavailable_repositories: 0 });
  assert.doesNotMatch(render(client, GitHubTasksPage), /aria-label="Repositorio de GitHub"/);
});

test("Mis tareas no atribuye una lista vacía a filtros o permisos sin evidencia", () => {
  const client = new QueryClient();
  client.setQueryData(QK.me(), { id: 22, role: "collaborator" });
  client.setQueryData(QK.myTasks(), []);
  client.setQueryData(QK.myGitHubTasks(22), { issues: [], unavailable_repositories: 0 });
  for (const page of [GitHubTasksPage, tasksWithStatus("in_progress")]) {
    const panel = render(client, page).split("<h3>Mis issues asignados</h3>")[1];
    assert.match(panel, /No hay issues visibles.*ninjatech\.json/);
    assert.doesNotMatch(panel, /filtro|Ver todos los estados|0 issues|No tienes acceso|deshabilitadas/);
  }
});

test("GitHub distingue resultados parciales de un fallo al actualizar y oculta el total anterior", async () => {
  const client = new QueryClient();
  const me = { id: 22, role: "collaborator" };
  const key = QK.myGitHubTasks(me.id);
  const item = githubIssue(44, "Entrega");
  client.setQueryData(QK.me(), me);
  client.setQueryData(QK.myTasks(), []);
  const panel = () => render(client, GitHubTasksPage).split("<h3>Mis issues asignados</h3>")[1];

  client.setQueryData(key, { issues: [], unavailable_repositories: 1 });
  assert.match(panel(), /Sin coincidencias en los datos disponibles/);
  assert.doesNotMatch(panel(), /No hay issues|ninjatech\.json|0 issues/);

  client.setQueryData(key, { issues: [item], unavailable_repositories: 1 });
  const partial = panel();
  assert.match(partial, /aria-label="Vínculos de GitHub"/);
  assert.match(partial, /1 issue · Parcial/);
  assert.match(partial, /Piloto · Sin rama declarada/);
  assert.match(partial, /Los resultados pueden estar incompletos/);

  await assert.rejects(client.fetchQuery({
    queryKey: key, retry: false, queryFn: async () => { throw new Error("Sin respuesta"); },
  }), /Sin respuesta/);
  // Cada render estático vuelve a montar la página. Inspecciona el fallo
  // ya resuelto sin que el montaje inicie otra consulta automáticamente.
  client.setQueryDefaults(key, { refetchOnMount: false });
  const error = panel();
  assert.doesNotMatch(error, /acme\/web#44|\d+ issues?\b|No hay issues|ninjatech\.json/);
  assert.match(error, /No se pudieron actualizar los issues/);

  client.setQueryData(key, { issues: [item], unavailable_repositories: 0 });
  const restored = panel();
  assert.match(restored, /acme\/web#44/);
  assert.doesNotMatch(restored, /Parcial|No se pudieron/);
});

test("Mis tareas marca como parcial cada recuento por hito hasta recuperar todos los repositorios", () => {
  const client = new QueryClient();
  const me = { id: 22, role: "collaborator" };
  client.setQueryData(QK.me(), me);
  client.setQueryData(QK.myTasks(), []);
  const issues = [githubIssue(44, "Entrega", "done"), githubIssue(45, "Entrega"), githubIssue(46, null)];
  for (const unavailable of [1, 0]) {
    client.setQueryData(QK.myGitHubTasks(me.id), { issues, unavailable_repositories: unavailable });
    const panel = render(client, GitHubTasksPage).split("<h3>Mis issues asignados</h3>")[1];
    const headers = [...panel.matchAll(/<header\b[^>]*>(.*?)<\/header>/gs)].map(([, html]) => textContent(html));
    assert.equal(headers.length, 2);
    assert.match(headers[0], /Entrega.*1 de 2/);
    assert.match(headers[1], /Sin hito asignado.*0 de 1/);
    for (const header of headers) {
      if (unavailable) assert.match(header, /Parcial/);
      else assert.doesNotMatch(header, /Parcial/);
    }
  }
});

function tasksWithStatus(status) {
  // El render estático elige el estado con el mismo aviso que manda el filtro de la
  // página. El desplegable vive en `FiltrosTareas`, y un cambio pedido desde una pieza
  // hija ya no repinta la página en un render estático: se pide al crear esa pieza.
  const { default: FilteredTasks } = cargarMisTareas(load, "../src/", tasksFixtures, (type, props, ...children) => {
    if (type?.name === "FiltrosTareas" && props.estado === "") props.onEstado(status);
    return React.createElement(type, props, ...children);
  });
  return FilteredTasks;
}

test("Mis tareas conserva el repositorio del padre y quita la sangría si el filtro lo oculta", () => {
  const client = new QueryClient();
  client.setQueryData(QK.me(), { id: 22, role: "collaborator" });
  client.setQueryData(QK.myTasks(), []);
  const parent = { ...githubIssue(44, "Entrega", "done"), title: "Diseño", url: "https://github.com/uno/web/issues/44" };
  const child = {
    ...githubIssue(45, "Entrega"), parent_number: 44, parent_title: parent.title,
    url: "https://github.com/uno/web/issues/45",
  };
  const external = { ...child, repository_id: 10, url: "https://github.com/dos/web/issues/45" };
  const key = QK.myGitHubTasks(22);
  client.setQueryData(key, { issues: [external, child, parent], unavailable_repositories: 0 });
  const links = (html) => [...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(([, href]) => href);
  const html = render(client, GitHubTasksPage);
  assert.deepEqual(links(html), [parent.url, child.url, external.url]);
  const [, localRow, externalRow] = html.match(/<li\b[^>]*>.*?<\/li>/gs);
  assert.match(localRow, /Parte de uno\/web#44 · Diseño/);
  assert.match(localRow, /\btarea-sub\b/);
  assert.match(externalRow, /Parte de dos\/web#44 · Diseño/);
  assert.doesNotMatch(externalRow, /\btarea-sub\b/);

  const filtered = render(client, tasksWithStatus("pending"));
  assert.deepEqual(links(filtered), [child.url, external.url]);
  assert.match(filtered, /Parte de uno\/web#44 · Diseño/);
  assert.match(filtered, /Parte de dos\/web#44 · Diseño/);
  assert.doesNotMatch(filtered, /\btarea-sub\b/);

  client.setQueryData(key, { issues: [parent, { ...child, milestone: null }], unavailable_repositories: 0 });
  const separate = render(client, GitHubTasksPage);
  assert.deepEqual(links(separate), [parent.url, child.url]);
  assert.match(separate, /Parte de uno\/web#44 · Diseño/);
  assert.doesNotMatch(separate, /\btarea-sub\b/);
});

test("En curso filtra tareas e issues, conserva vínculos y no suma cierres al hito", () => {
  const client = new QueryClient();
  const me = { id: 22, role: "collaborator" };
  client.setQueryData(QK.me(), me);
  client.setQueryData(QK.myTasks(), [{ ...tasks[0], status: "in_progress" }, tasks[1]]);
  const FilteredTasks = tasksWithStatus("in_progress");
  const parent = { ...githubIssue(44, "Entrega"), title: "Diseño" };
  const active = { ...githubIssue(45, "Entrega", "in_progress"), parent_number: 44, parent_title: parent.title };
  const closed = { ...githubIssue(46, "Entrega", "done"), repository_id: 10, url: "https://github.com/acme/api/issues/46" };
  const issues = [parent, active, closed, { ...githubIssue(47, null), project_id: 10, project_name: "Pruebas" }];
  for (const unavailable of [0, 1]) {
    client.setQueryData(QK.myGitHubTasks(me.id), { issues, unavailable_repositories: unavailable });
    const html = render(client, FilteredTasks);
    assert.match(html, /Tarea #123/);
    assert.doesNotMatch(html, /Tarea #124/);
    const panel = html.split("<h3>Mis issues asignados</h3>")[1];
    assert.match(panel, /aria-label="Proyecto de GitHub"/);
    assert.match(panel, /aria-label="Repositorio de GitHub"/);
    assert.match(panel, /aria-label="Vínculos de GitHub"/);
    assert.match(panel, /class="badge badge-info[^"]*">En curso<\/span>/);
    assert.match(panel, /Parte de acme\/web#44 · Diseño/);
    assert.doesNotMatch(panel, /tarea-sub|issues\/(44|46|47)"/);
    assert.match(panel, /0 de 1 cerrado/);
    assert.match(panel, unavailable ? /1 issue · Parcial/ : /1 issue<\/span>/);
    assert.match(panel, /etiqueta.*«En curso»/);

    client.setQueryData(QK.myGitHubTasks(me.id), { issues: [parent], unavailable_repositories: unavailable });
    const empty = render(client, FilteredTasks).split("<h3>Mis issues asignados</h3>")[1];
    assert.match(empty, unavailable ? /Sin coincidencias en los datos disponibles/ : /No hay issues.*filtro/);
    assert.doesNotMatch(empty, /ninjatech\.json/);
    assert.match(empty, /<button\b[^>]*>Ver todos los estados<\/button>/);
  }
});

test("Mis tareas distingue dos títulos iguales y solo cambia el estado de la tarea elegida", async () => {
  const settled = Promise.withResolvers();
  const client = new QueryClient({
    mutationCache: new MutationCache({ onSettled: (_, error) => settled.resolve(error) }),
  });
  const me = { id: 22, role: "collaborator" };
  const github = { issues: [], unavailable_repositories: 0 };
  client.setQueryData(QK.me(), me);
  client.setQueryData(QK.myTasks(), tasks);
  client.setQueryData(QK.myGitHubTasks(me.id), github);
  const changes = [];
  const selectors = [];
  const { default: MyTasks } = cargarMisTareas(load, "../src/", {
    "@/lib/query-keys": { QK },
    "@/lib/api": { getMe: async () => me, updateMyTaskStatus: async (id, status) => changes.push([id, status]) },
    "@/lib/github-task-families": require("../src/lib/github-task-families.ts"),
    "@/lib/api/projects": { getMyGitHubTasks: async () => github },
    "@/lib/task-assignees": require("../src/lib/task-assignees.ts"),
    "@/components/horas/anotar-horas": { AnotarHoras: () => null },
    "@/lib/alerts": {},
    "./create-task-dialog": {},
    "@/lib/task-evidence": require("../src/lib/task-evidence.ts"),
    "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => "write" }) },
    "next/navigation": { useSearchParams: () => new URLSearchParams() },
  }, (type, props, ...children) => {
    if (type === "select" && props["aria-label"]?.startsWith("Estado de la tarea")) selectors.push(props);
    return React.createElement(type, props, ...children);
  });
  checkReferences(client, MyTasks);
  const labels = tasks.map(({ id }) => `Estado de la tarea ${id}, ${title}`);
  assert.deepEqual(selectors.map((s) => s["aria-label"]), labels);
  selectors[1].onChange({ target: { value: "done" } });
  assert.equal(await settled.promise, null);
  assert.deepEqual(changes, [[124, "done"]]);
});

test("la lista del portal muestra la referencia junto a cada título repetido", () => {
  const client = new QueryClient();
  client.setQueryData(QK.portalProjectTasks(9), tasks);
  const { ProjectTasks } = load("../src/app/(portal)/portal/projects/[projectId]/project-tasks.tsx", {
    "@/lib/query-keys": { QK },
    "@/lib/api/projects": {},
    "./project-tasks.module.css": {},
  });
  checkReferences(client, ProjectTasks, { projectId: 9 });
});

const trackingModules = {
  "@/lib/query-keys": { QK },
  "@/lib/phase-progress": load("../src/lib/phase-progress.ts", {}),
  "@/lib/upcoming-tasks": load("../src/lib/upcoming-tasks.ts", {}),
};
const trackingViewModules = {
  ...trackingModules,
  "./project-alliances": { ProjectAlliances: () => null },
  "./project-inbox": { ProjectInbox: () => null },
  "@/components/ui/modal": {}, "@/lib/alerts": {}, "@/lib/api/project-plan": {},
  "@/lib/api/tracking": {}, "@/lib/auth": {}, "@/lib/session-expired": {}, "@/lib/validation": {},
};
const { SeguimientoVista } = cargarSeguimiento(load, "../src/", trackingViewModules);
const { ProyectoResumen } = load("../src/components/portal/proyecto-resumen.tsx", {
  ...trackingModules,
  "@/lib/api": {}, "@/lib/labels": load("../src/lib/labels.ts", {}),
  "./etiquetas": {}, "./portal.module.css": {},
});

function trackingClient(data, options) {
  const client = new QueryClient(options);
  client.setQueryData(QK.tracking(9), {
    id: 9, name: "Proyecto de prueba", status: "in_progress", progress_percent: 0,
    tasks_done: 0, tasks_total: tasks.length, phases: [], now: [], next_up: [],
    team: [], devices: [], updates: [], ...data,
  });
  return client;
}

function trackingSection(client, heading) {
  const html = render(client, SeguimientoVista, { proyectoId: 9, modo: "cliente" });
  const section = html.split(`<h3>${heading}</h3>`)[1]?.split("</section>")[0];
  assert.ok(section, `Falta la sección ${heading}`);
  return section;
}

function rows(section) {
  return [...section.matchAll(/<li\b[^>]*>(.*?)<\/li>/gs)].map(([, row]) => textContent(row));
}

test("el resumen y el detalle respetan el avance de la fase actual incluso sin tareas", () => {
  for (const [source, percent, tasks_done, tasks_total, expected] of [
    ["repo", 75, 1, 4, "75%"], ["manual", 20, 3, 4, "20%"], ["repo", 0, 3, 4, "0%"],
    ["repo", 100, 0, 0, "100%"], ["linea", undefined, 1, 4, "25%"], ["linea", undefined, 0, 0, "Sin tareas"],
  ]) {
    const phase = { key: "diagnostico", label: "Diagnóstico", state: "current", source, percent, tasks_done, tasks_total };
    const client = trackingClient({ phases: [phase], tasks_done, tasks_total, progress_percent: 33 });
    const detail = trackingSection(client, "Recorrido de etapas");
    const summary = render(client, ProyectoResumen, { proyecto: { id: 9 } });
    assert.equal(textContent(detail).includes("Desde GitHub"), source === "repo");
    assert.equal(textContent(summary).includes("Desde GitHub"), source === "repo");
    assert.ok(textContent(detail).includes(expected));
    assert.equal(summary.match(/--avance:(\d+%)/)?.[1], expected === "Sin tareas" ? "0%" : expected);
    assert.ok(textContent(summary).includes(expected));
    assert.ok(textContent(summary).includes("33%"));
  }
});

test("una recarga fallida no presenta porcentajes antiguos como actuales", async () => {
  const phase = { key: "diagnostico", label: "Diagnóstico", state: "current", source: "repo", percent: 75,
    tasks_done: 1, tasks_total: 4 };
  const client = trackingClient({ phases: [phase], progress_percent: 33 });
  const key = QK.tracking(9);
  const summary = () => textContent(render(client, ProyectoResumen, {
    proyecto: { id: 9, name: "Piloto", status: "active" },
  }));
  assert.match(summary(), /75%/);
  await assert.rejects(client.fetchQuery({
    queryKey: key, retry: false, queryFn: async () => { throw new Error("503"); },
  }), /503/);
  client.setQueryDefaults(key, { refetchOnMount: false });
  assert.doesNotMatch(summary(), /75%|33%|Desde GitHub/);
  assert.match(summary(), /no está disponible/);
  client.setQueryData(key, (data) => ({ ...data, phases: [{ ...phase, percent: 40 }] }));
  assert.match(summary(), /40%/);
  assert.doesNotMatch(summary(), /75%|no está disponible/);
});

async function syncRepositories(repositories, prepare, duringSync) {
  const settled = Promise.withResolvers();
  const client = trackingClient({ can_manage: true, candidate_devices: null }, {
    mutationCache: new MutationCache({ onSettled: (_, error) => settled.resolve(error) }),
  });
  prepare?.(client);
  const phases = [{ key: "diagnostico", repo_percent: 75 }];
  const notices = [];
  const capture = (level) => (title, text) => notices.push({ level, title, text });
  let sync;
  const { SeguimientoVista } = cargarSeguimiento(load, "../src/", {
    ...trackingViewModules,
    "@/components/ui/modal": { Modal: () => null },
    "@/lib/session-expired": { ApiError: Error },
    "@/lib/auth": { getStoredUser: () => ({ role: "admin" }), isAdminRole: (role) => role === "admin" },
    "@/lib/alerts": { notifySuccess: capture("success"), notifyWarning: capture("warning"), notifyError: capture("error") },
    "@/lib/api/tracking": { syncPhaseSettings: async (id) => {
      assert.equal(id, 9);
      duringSync?.(client);
      if (repositories instanceof Error) throw repositories;
      return { repositories, phases };
    } },
  }, (type, props, ...children) => {
    if (type === "button" && children.some((child) => child?.props?.children === "Sincronizar con GitHub")) {
      sync = props.onClick;
    }
    return React.createElement(type, props, ...children);
  });
  render(client, SeguimientoVista, { proyectoId: 9, modo: "equipo" });
  sync();
  assert.equal(await settled.promise, repositories instanceof Error ? repositories : null);
  assert.equal(notices.length, 1);
  if (repositories.length > 0 && repositories.every((repo) => repo.status === "ok")) {
    assert.deepEqual(client.getQueryData(QK.trackingPhases(9)), phases);
    assert.equal(client.getQueryState(QK.tracking(9)).isInvalidated, true);
  } else {
    assert.equal(client.getQueryData(QK.trackingPhases(9)), undefined);
    assert.equal(client.getQueryState(QK.tracking(9)).isInvalidated, false);
  }
  return notices[0];
}

const web = { name: "web", status: "ok", milestones: 1, manifest: true };
const api = { name: "api", status: "sin_app", milestones: 0, manifest: false };
const docs = { name: "docs", status: "error", milestones: 0, manifest: false };

async function syncWithIssues(repositories, { active = false, profile = true, duringSync } = {}) {
  const key = QK.myGitHubTasks(37);
  const untouched = [QK.myGitHubTasks(22), QK.myGitHubTasks(), [...key, "detalle"]];
  let client, unsubscribe, reads = 0;
  try {
    await syncRepositories(repositories, (cache) => {
      client = cache;
      if (profile) client.setQueryData(QK.me(), { id: 37, role: "admin" });
      for (const queryKey of [key, ...untouched]) client.setQueryData(queryKey, { issues: [] });
      const observer = new QueryObserver(client, {
        queryKey: key, staleTime: Infinity,
        queryFn: async () => { reads++; return { issues: [{ number: 44 }] }; },
      });
      // Al plegar el panel se conserva la consulta, pero sin suscriptores.
      unsubscribe = observer.subscribe(() => {});
      if (!active) unsubscribe();
    }, duringSync);
    for (const queryKey of untouched) assert.equal(client.getQueryState(queryKey).isInvalidated, false);
    return { reads, stale: client.getQueryState(key).isInvalidated, issues: client.getQueryData(key).issues };
  } finally {
    if (active) unsubscribe?.();
  }
}

test("sincronizar con el panel abierto actualiza solo los issues del perfil cargado", async () => {
  assert.deepEqual(await syncWithIssues([web], { active: true }), {
    reads: 1, stale: false, issues: [{ number: 44 }],
  });
});

test("sincronizar con el panel plegado invalida solo la consulta personal sin volver a pedirla", async () => {
  assert.deepEqual(await syncWithIssues([web]), { reads: 0, stale: true, issues: [] });
});

test("si cambia el perfil durante la sincronización no se refrescan los issues de ninguna de las dos cuentas", async () => {
  const duringSync = (client) => client.setQueryData(QK.me(), { id: 22, role: "admin" });
  assert.deepEqual(await syncWithIssues([web], { active: true, duringSync }), {
    reads: 0, stale: false, issues: [],
  });
});

test("sin perfil o con sincronización parcial o fallida se conservan las consultas de issues", async () => {
  const unchanged = { reads: 0, stale: false, issues: [] };
  assert.deepEqual(await syncWithIssues([web], { profile: false }), unchanged);
  for (const result of [[web, api], [docs], [], new Error("Sin conexión")]) {
    assert.deepEqual(await syncWithIssues(result, { active: true }), unchanged);
  }
});

test("la sincronización completa informa los hitos de cada repositorio, incluso si no hay ninguno", async () => {
  const notice = await syncRepositories([web, { ...docs, status: "ok" }]);
  assert.equal(notice.level, "success");
  assert.match(notice.text, /web.*1 hito leído\b/);
  assert.match(notice.text, /docs.*0 hitos leídos.*sin ninjatech\.json.*nombre/);
});

test("la sincronización parcial identifica el repositorio que necesita la aplicación", async () => {
  const notice = await syncRepositories([web, api]);
  assert.equal(notice.level, "warning");
  assert.match(notice.title, /parcial/i);
  assert.match(notice.text, /Se conserva el avance anterior/);
  assert.match(notice.text, /con ninjatech\.json/);
  assert.match(notice.text, /web.*1 hito leído\b/);
  assert.match(notice.text, /api.*instálala/i);
});

test("una respuesta sin repositorios leídos no anuncia éxito", async () => {
  const notice = await syncRepositories([api, docs]);
  assert.equal(notice.level, "error");
  assert.match(notice.text, /api.*instálala/i);
  assert.match(notice.text, /docs.*intenta/i);
  assert.doesNotMatch(notice.text, /sin ninjatech\.json/);
  assert.equal((await syncRepositories([])).level, "error");
});

test("Ahora distingue las tareas en curso con el mismo título y responsable", () => {
  const person = "Ana Pérez";
  const client = trackingClient({
    now: tasks.map(({ id, title }) => ({ task_id: id, title, person, phase: null })),
  });
  assert.deepEqual(rows(trackingSection(client, "Ahora")), tasks.map(({ id }) => `Tarea #${id} ${title} ${person}`));
});

function checkUpcoming(data, expected, first = expected[0]) {
  const client = trackingClient(data);
  const detail = trackingSection(client, "Lo próximo");
  assert.deepEqual(rows(detail), expected);
  if (!expected.length) assert.equal(textContent(detail), "No hay próximas tareas programadas.");
  const summary = render(client, ProyectoResumen, { proyecto: { id: 9 } });
  const next = [...summary.matchAll(/<dt>Lo que sigue<\/dt><dd\b[^>]*>(.*?)<\/dd>/gs)];
  assert.deepEqual(next.map(([, value]) => textContent(value)), first ? [first] : []);
}

test("Lo próximo respeta el orden de títulos repetidos y el resumen muestra solo el primero", () => {
  checkUpcoming({
    next_tasks: [{ task_id: 124, title }, { task_id: 123, title }],
    next_up: ["Tarea anterior"],
  }, ["Tarea #124 " + title, "Tarea #123 " + title], "Tarea #124 · " + title);
});

test("una lista de próximas tareas vacía descarta los títulos anteriores en ambas vistas", () => {
  checkUpcoming({ next_tasks: [], next_up: ["Tarea anterior"] }, []);
});

test("sin next_tasks ambas vistas conservan los títulos antiguos sin inventar números", () => {
  checkUpcoming({ next_up: [title, "Revisar el informe"] }, [title, "Revisar el informe"]);
});

function cachedAssignments() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
  client.setQueryData(QK.myTasks(), tasks);
  client.setQueryData(QK.myGitHubTasks(22), {
    issues: [{
      repository_id: 1, project_id: 9, project_name: "Piloto", number: 44, title: "Revisar el portal",
      url: "https://github.com/acme/web/issues/44", status: "pending", branch: "feature/44", milestone: "Entrega",
    }],
    unavailable_repositories: 0,
  });
  return client;
}

function checkAssignmentsHidden(html) {
  const text = textContent(html);
  assert.doesNotMatch(text, /Tarea #123|Entrega del buzón|Total interno|\d+ tareas? internas?/);
  assert.doesNotMatch(text, /Nueva tarea|Actualizar issues|acme\/web#44|Revisar el portal|\d+ issues?\b/);
  assert.doesNotMatch(html, /<select\b|github\.com\/acme\/web\/issues\/44/);
}

test("mientras carga el perfil se omiten métricas, asignaciones y acciones de Mis tareas", () => {
  const html = render(cachedAssignments(), GitHubTasksPage);
  checkAssignmentsHidden(html);
  assert.match(textContent(html), /cargando|consultando|verificando/i);
});

test("si falla la segunda lectura del perfil se oculta la caché hasta recuperar el perfil", async () => {
  const client = cachedAssignments();
  const profile = { id: 22, role: "admin" };
  client.setQueryData(QK.me(), profile);
  const initial = textContent(render(client, GitHubTasksPage));
  for (const value of ["Nueva tarea", "Total interno", "Tarea #123", "acme/web#44"]) assert.ok(initial.includes(value));

  await assert.rejects(client.fetchQuery({
    queryKey: QK.me(), queryFn: async () => { throw new Error("503"); },
  }), /503/);
  assert.deepEqual(client.getQueryData(QK.me()), profile);
  const failed = render(client, GitHubTasksPage);
  checkAssignmentsHidden(failed);
  assert.match(failed, /role="alert"/);
  assert.match(failed, /<button\b[^>]*>Reintentar<\/button>/);

  client.setQueryData(QK.me(), profile);
  assert.equal(textContent(render(client, GitHubTasksPage)), initial);
});

test("los roles externos no ven las asignaciones anteriores aunque se conserve el mismo identificador", () => {
  const client = cachedAssignments();
  for (const role of ["client", "partner"]) {
    client.setQueryData(QK.me(), { id: 22, role });
    checkAssignmentsHidden(render(client, GitHubTasksPage));
  }
});

test("el enlace recibido desde tickets enfoca la tarea exacta aun si pertenece a otro responsable", () => {
  const client = new QueryClient();
  const me = { id: 22, role: "admin" };
  client.setQueryData(QK.me(), me);
  client.setQueryData(QK.myTasks(), [{ ...tasks[0], evidence: { id: 7, kind: "ticket", title: "Seguimiento" } },
    { ...tasks[1], assigned_user_id: 32, evidence: { id: 7, kind: "finding", title: "Revisar", review_id: 14 } }]);
  client.setQueryData(QK.myGitHubTasks(me.id), { issues: [] });
  for (const [id, href] of [[123, "/dashboard/support-tickets?ticket=7"], [124, "/dashboard/security-reviews/14?hallazgo=7"]]) {
    const { default: Page } = cargarMisTareas(load, "../src/", {
      ...tasksFixtures,
      "next/navigation": { useSearchParams: () => new URLSearchParams(`tarea=${id}`) },
      "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => "read" }) },
    });
    const html = render(client, Page);
    assert.ok(html.includes(`href="${href}"`));
    assert.deepEqual(textContent(html).match(/Tarea #[0-9]+/g), [`Tarea #${id}`]);
    assert.doesNotMatch(html, /Editar tarea|Nueva tarea/);
  }
});

test("el vínculo de vuelta distingue tickets y hallazgos con id idéntico y respeta el acceso a tareas", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const source = "../src/components/tasks/linked-tasks.tsx";
  const request = async () => assert.fail("Solo se usa la caché");
  for (const kind of ["ticket", "finding"]) {
    const task = kind === "ticket" ? tasks[0] : tasks[1];
    client.setQueryData(QK.linkedTasks(kind, 7), [task]);
    for (const level of ["read", "none"]) {
      const { LinkedTasks } = load(source, {
        "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => level }) },
        "@/lib/query-keys": { QK },
        "@/lib/api/projects": { getLinkedTasks: request },
      });
      const html = render(client, LinkedTasks, { kind, id: 7, expanded: true });
      if (level === "none") assert.equal(html, "");
      else assert.ok(html.includes(`href="/dashboard/mis-tareas?tarea=${task.id}"`));
    }
  }
});

test("una referencia incorrecta no abre otro ticket ni genera enlaces arbitrarios", () => {
  const { positiveId, evidenceUrl } = require("../src/lib/task-evidence.ts");
  for (const bad of ["0", "-1", "8f", "1e3", "9007199254740992", null]) assert.equal(positiveId(bad), null);
  assert.equal(evidenceUrl({ id: 4, kind: "finding" }), null);
  assert.equal(evidenceUrl({ id: -1, kind: "ticket" }), null);
});

test("una incidencia permite escoger únicamente entre los proyectos del cliente y requiere doble escritura", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(QK.ticketProject(7), { project_id: null, project_name: null });
  client.setQueryData(QK.projects(), [{ id: 9, client_id: 1, name: "Piloto" }, { id: 10, client_id: 2, name: "Ajeno" }]);
  function read(tasks, tickets) {
    const { IncidentProject } = load("../src/components/tasks/incident-project.tsx", {
      "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: path => path.endsWith("/mis-tareas") ? tasks : tickets }) },
      "@/lib/query-keys": { QK }, "@/lib/api/projects": { getProjects: unexpectedQuery, getTicketProject: unexpectedQuery },
    });
    return render(client, IncidentProject, { ticketId: 7, clientId: 1 });
  }
  for (const other of ["none", "read"]) {
    assert.equal(read(other, "write"), "");
    assert.equal(read("write", other), "");
  }
  const html = read("write", "write");
  assert.match(html, /#9 · Piloto/);
  assert.doesNotMatch(html, /Ajeno/);
  client.setQueryData(QK.ticketProject(7), { project_id: 9, project_name: "Piloto" });
  const linked = read("write", "write");
  assert.match(linked, /Proyecto #9 · Piloto/);
  assert.doesNotMatch(linked, /select|Vincular al proyecto/);
});

test("cada ruta consulta solo el origen seleccionado y asociar un proyecto envía únicamente su id", async () => {
  const calls = [];
  const api = load("../src/lib/api/projects.ts", {
    "./client": { request: async (...args) => calls.push(args) },
  });
  await api.getTaskEvidence(9);
  await api.getLinkedTasks("ticket", 7);
  await api.getLinkedTasks("finding", 7);
  await api.getTicketProject(7);
  await api.linkTicketProject(7, 9);
  assert.deepEqual(calls, [
    ["/project-tasks/evidence?project_id=9"],
    ["/project-tasks/?ticket_id=7"],
    ["/project-tasks/?finding_id=7"],
    ["/project-tasks/evidence/tickets/7"],
    ["/project-tasks/evidence/tickets/7", { method: "PUT", body: '{"project_id":9}' }],
  ]);
});
