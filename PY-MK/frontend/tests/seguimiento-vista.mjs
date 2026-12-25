import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { cargarSeguimiento } from "./soporte/seguimiento.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const ts = require("typescript");

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => fixtures[name] ?? require(name));
  return exports;
}

class ApiError extends Error {
  constructor(status) { super("Error " + status); this.status = status; }
}
const auth = { getStoredUser: () => ({ id: 7, role: "admin" }), isAdminRole: (role) => role === "admin" };
const { QK } = load("lib/query-keys.ts", { "@/lib/auth": auth });
const fixtures = {
  "@/lib/query-keys": { QK }, "@/lib/auth": auth, "@/lib/session-expired": { ApiError },
  "@/lib/phase-progress": load("lib/phase-progress.ts"), "@/lib/upcoming-tasks": load("lib/upcoming-tasks.ts"),
  "@/lib/api/tracking": {}, "@/lib/alerts": {}, "@/lib/api/project-plan": {}, "@/lib/validation": {},
  "@/components/ui/modal": { Modal: () => null },
  "./project-alliances": { ProjectAlliances: () => null }, "./project-inbox": { ProjectInbox: () => null },
};
const { SeguimientoVista } = cargarSeguimiento(load, "", fixtures);

const project = {
  id: 9, name: "Piloto", line: "dev", status: "active", can_manage: true, can_manage_team: true, has_client: true,
  has_github_repository: false, tasks_total: 0, tasks_done: 0, progress_percent: 0, candidate_devices: null,
  start_date: "2026-12-01", end_date: null, phases: [], devices: [], team: [], updates: [], now: [], next_up: [],
};

async function renderAfter(error) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } } });
  client.setQueryData(QK.tracking(9), project);
  if (error) {
    await assert.rejects(client.fetchQuery({ queryKey: QK.tracking(9), queryFn: async () => { throw error; } }));
  }
  return renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
    React.createElement(SeguimientoVista, { proyectoId: 9, modo: "equipo" })));
}

test("un corte al refrescar conserva la pantalla y sus acciones, y avisa", async () => {
  for (const error of [new Error("Red"), new ApiError(503)]) {
    const html = await renderAfter(error);
    assert.match(html, /Se muestra lo último que se recibió.*Reintentar/s);
    assert.match(html, /Piloto/);
    assert.match(html, /Publicar avance/);
    assert.match(html, /seccion=alianzas/);
  }
  assert.doesNotMatch(await renderAfter(), /Se muestra lo último/);
});

test("perder el acceso al proyecto deja de mostrar lo que había en caché", async () => {
  for (const status of [401, 403, 404]) {
    const html = await renderAfter(new ApiError(status));
    assert.match(html, /No pudimos cargar este proyecto/);
    assert.doesNotMatch(html, /Piloto/);
  }
});

test("las fechas del proyecto se leen en día, mes y año sin moverse de día", async () => {
  assert.match(await renderAfter(), /01\/12\/2026 · Sin fecha de cierre/);
});