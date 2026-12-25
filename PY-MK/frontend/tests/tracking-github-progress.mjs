import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { cargarSeguimiento } from "./soporte/seguimiento.mjs";

const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require", "React"])(exports, (name) => fixtures[name] ?? require(name), React);
  return exports;
}

const viewer = { id: 7, role: "admin" };
const auth = { getStoredUser: () => viewer, isAdminRole: (role) => role === "admin" };
const { QK } = load("lib/query-keys.ts", { "@/lib/auth": auth });
const complete = {
  github_phases: { implementacion: { closed: 5, total: 21, percent: 24 } },
  repositories: [{ name: "web", status: "ok", milestones: 1, manifest: true }],
};
const requests = [];
let response;
const { SeguimientoVista } = cargarSeguimiento(load, "", {
  "@/lib/query-keys": { QK }, "@/lib/auth": auth, "@/lib/session-expired": { ApiError: Error },
  "@/lib/phase-progress": load("lib/phase-progress.ts"),
  "@/lib/upcoming-tasks": load("lib/upcoming-tasks.ts"),
  "@/lib/api/tracking": load("lib/api/tracking.ts", { "./client": {
    request: async (path, options) => {
      requests.push([options.method ?? "GET", path]);
      if (response instanceof Error) throw response;
      return response;
    },
  } }),
  "@/lib/alerts": {}, "@/lib/api/project-plan": {}, "@/lib/validation": {},
  "@/components/ui/modal": { Modal: () => null },
  "./project-alliances": { ProjectAlliances: () => null },
  "./project-inbox": { ProjectInbox: () => null },
});

const phase = {
  key: "implementacion", label: "Desarrollo", state: "current", source: "linea", percent: 0,
  tasks_total: 0, tasks_done: 0, weight: 3,
};

function tracking(overrides = {}) {
  // Cada render estático crea otro montaje. Inspeccionamos la respuesta sin volver a consultar.
  const client = new QueryClient({ defaultOptions: { queries: { refetchOnMount: false, retryOnMount: false } } });
  const trackingKey = QK.tracking(9);
  client.setQueryData(trackingKey, {
    id: 9, has_github_repository: true, can_manage: true, can_manage_team: true, name: "Piloto", line: "dev", status: "active",
    tasks_total: 0, tasks_done: 0, phases: [phase], progress_percent: 0, candidate_devices: null,
    devices: [], team: [], updates: [], now: [], next_up: [], ...overrides,
  });
  viewer.id = 7;
  viewer.role = "admin";
  requests.length = 0;
  function render(modo = "equipo", section, readOnly = false, teamSummary) {
    return renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
      React.createElement(SeguimientoVista, { proyectoId: 9, modo, section, readOnly, teamSummary })));
  }
  function options() {
    return client.getQueryCache().findAll({ queryKey: QK.trackingPhases(9) })
      .find((query) => query.options.enabled)?.options;
  }
  async function read(data, fresh = false) {
    response = data;
    return client.fetchQuery({ ...options(), staleTime: fresh ? 0 : options().staleTime });
  }
  return { render, options, read, saved: () => client.getQueryData(trackingKey) };
}

test("al abrir el Centro de mando, 5 de 21 son 24% sin guardar ni consultar dos veces", async () => {
  const view = tracking({ phases: [phase, { ...phase, key: "transferencia", state: "todo", label: "Entrega", weight: 1 }] });
  assert.doesNotMatch(view.render(), /Avance total: 0%|<span>0%<\/span>/);
  assert.equal(view.options().staleTime, 60_000);
  assert.equal(view.options().refetchInterval, 60_000);
  await view.read(complete);
  await view.read(complete);
  assert.deepEqual(requests, [["GET", "/tracking/projects/9/phases/github"]]);
  assert.match(view.render(), /Desarrollo.*Desde GitHub.*5 de 21 issues cerrados.*24%/s);
  assert.match(view.render(), /Avance total: 18%/);
  assert.equal(view.saved().phases[0].percent, 0);
  viewer.id = 11;
  assert.doesNotMatch(view.render(), /5 de 21|24%/);
});

test("la lectura conserva los porcentajes manuales y distingue un hito con cero cierres", async () => {
  const manual = tracking({ phases: [{ ...phase, source: "manual", percent: 35 }], progress_percent: 35 });
  manual.render();
  await manual.read(complete);
  assert.match(manual.render(), /Avance manual.*35%/s);
  assert.doesNotMatch(manual.render(), /5 de 21|24%/);
  const zero = tracking();
  zero.render();
  await zero.read({ ...complete, github_phases: { implementacion: { closed: 0, total: 21, percent: 0 } } });
  assert.match(zero.render(), /0 de 21 issues cerrados.*<span>0%<\/span>/s);
  assert.doesNotMatch(zero.render(), /GitHub no devolvió hitos|No hay hitos con issues/);
});

test("el avance diferencia una lectura sin hitos de hitos sin issues vinculados a las etapas", async () => {
  const view = tracking();
  view.render();
  const empty = { name: "web", status: "ok", milestones: 0, manifest: false };
  await view.read({ ...complete, repositories: [{ ...empty, milestones: 1 }] });
  assert.match(view.render(), /5 de 21 issues cerrados.*24%/s);
  await view.read({ repositories: [empty], github_phases: {} }, true);
  assert.match(view.render(), /GitHub no devolvió hitos/);
  assert.doesNotMatch(view.render(), /No hay hitos con issues|5 de 21|24%|Avance total: 0%|<span>0%<\/span>/);
  await view.read({ repositories: [empty, { ...empty, name: "api", milestones: 2 }], github_phases: {} }, true);
  assert.match(view.render(), /No hay hitos con issues vinculados a estas etapas/);
  assert.doesNotMatch(view.render(), /GitHub no devolvió hitos|Avance total: 0%|<span>0%<\/span>/);
});

test("si falla GitHub se conserva la lectura completa o el avance guardado y se ofrece reintentar", async () => {
  const view = tracking({ phases: [{ ...phase, source: "repo", percent: 16 }], progress_percent: 16 });
  view.render();
  await assert.rejects(view.read(new Error("Red")), /Red/);
  assert.match(view.render(), /16%.*seguimiento guardado.*Reintentar/s);
  assert.doesNotMatch(view.render(), /GitHub no devolvió hitos|No hay hitos con issues/);
  await view.read(complete);
  const partial = { github_phases: {}, repositories: [...complete.repositories, { name: "api", status: "error" }] };
  await assert.rejects(view.read(partial, true), /parcial/);
  assert.match(view.render(), /24%.*Lectura parcial.*última lectura completa.*Reintentar/s);
  await view.read(complete, true);
  assert.doesNotMatch(view.render(), /Lectura parcial|Reintentar/);
  await assert.rejects(view.read(Object.assign(new Error("Sin acceso"), { status: 404 }), true));
  assert.doesNotMatch(view.render(), /5 de 21|24%/);
});

test("sin repositorio, sin acceso, en portal o con el proyecto completado se omite la lectura", () => {
  for (const overrides of [{ has_github_repository: false }, { can_manage: false }, { status: "completed" }]) {
    const view = tracking(overrides);
    view.render();
    assert.equal(view.options(), undefined);
  }
  const view = tracking();
  view.render("cliente");
  assert.equal(view.options(), undefined);
  viewer.role = "collaborator";
  view.render();
  assert.equal(view.options(), undefined);
});

test("los accesos directos adelantan el destino sin quitar el resumen ni repetir secciones", () => {
  const view = tracking();
  for (const section of ["inbox", "alianzas"]) {
    const html = view.render("equipo", section);
    assert.ok(html.includes("centro-resumen"));
    assert.equal(html.split('id="centro-' + section + '"').length, 2);
    assert.ok(html.indexOf('id="centro-' + section + '"') < html.indexOf('id="centro-resumen"'));
  }
  assert.doesNotMatch(view.render("cliente", "inbox"), /Secciones del centro de mando/);
  viewer.role = "collaborator";
  const staff = view.render("equipo", "alianzas");
  for (const html of [tracking({ can_manage_team: false }).render("equipo", "alianzas"),
    tracking().render("equipo", "alianzas", true)]) {
    assert.doesNotMatch(html, /seccion=alianzas/);
    assert.match(html, /seccion=inbox/);
  }
  assert.doesNotMatch(staff, /seccion=alianzas/);
  assert.match(staff, /seccion=inbox/);
  assert.ok(staff.indexOf('id="centro-resumen"') < staff.indexOf('id="centro-alianzas"'));
});

test("el Centro transmite solo el permiso del proyecto y no monta el panel en el portal", () => {
  const renderTeam = ({ canManageTeam, hasRepository }) =>
    canManageTeam ? (hasRepository ? "Ver issues del equipo" : "Conectar repositorio") : "Solo personal";
  const center = (props, modo = "equipo", readOnly = false) =>
    tracking(props).render(modo, undefined, readOnly, renderTeam);
  assert.match(center({}), /Ver issues del equipo/);
  assert.match(center({}, "equipo", true), /Ver issues del equipo/);
  assert.match(center({ has_github_repository: false }), /Conectar repositorio/);
  assert.match(center({ can_manage_team: false }), /Solo personal/);
  assert.doesNotMatch(center({ can_manage: false }), /Ver issues del equipo|Solo personal/);
  assert.doesNotMatch(center({}, "cliente"), /Ver issues del equipo|Solo personal/);
});
