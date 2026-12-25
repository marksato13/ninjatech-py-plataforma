import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import { cargarPostulacion } from "./soporte/postulacion.mjs";

const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");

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

function recruitment(request) {
  return load("lib/api/recruitment.ts", { "./client": { request } });
}

test("el cambio lleva el estado esperado y omite el aviso por defecto", async () => {
  const calls = [];
  const api = recruitment(async (path, { method, body }) => {
    calls.push({ path, method, body: JSON.parse(body) });
    return { id: 42, status: "screening", notification_status: "not_requested" };
  });
  const result = await api.updateJobApplicationStatus(42, "screening", "new");
  assert.equal(result.notification_status, "not_requested");
  assert.deepEqual(calls, [{
    path: "/job-applications/42", method: "PATCH",
    body: { status: "screening", expected_status: "new", notify_candidate: false },
  }]);
});

test("el aviso explícito usa solo la transición y el indicador, sin destinatarios ni texto libre", async () => {
  for (const outcome of ["sent", "failed", "unchanged"]) {
    const calls = [];
    const api = recruitment(async (path, options) => {
      calls.push({ path, ...options, body: JSON.parse(options.body) });
      return { id: 83, status: "interview", notification_status: outcome };
    });
    const result = await api.updateJobApplicationStatus(83, "interview", "screening", true);
    assert.deepEqual(calls, [{
      path: "/job-applications/83", method: "PATCH",
      body: { status: "interview", expected_status: "screening", notify_candidate: true },
    }]);
    assert.equal(result.status, "interview");
    assert.equal(result.notification_status, outcome);
  }
});

test("un conflicto de estado se propaga sin reenviar la actualización", async () => {
  let attempts = 0;
  const conflict = Object.assign(new Error("El estado cambió"), { status: 409 });
  const api = recruitment(async () => { attempts++; throw conflict; });
  await assert.rejects(api.updateJobApplicationStatus(42, "interview", "new", true), conflict);
  assert.equal(attempts, 1);
});

const { QK } = load("lib/query-keys.ts", { "@/lib/auth": {} });
function detail(role) {
  const client = new QueryClient();
  client.setQueryData(QK.jobApplication(42), {
    application: { id: 42, status: "new", full_name: "Perfil de prueba", email: "perfil@example.invalid" },
    assignments: [{ id: 9, reviewer_user_id: 7, role: "reviewer" }],
    timeline: [], notes: [], reviews: [], attachments: [],
  });
  const { page: Page } = cargarPostulacion(load, {
    "next/link": "a", "next/navigation": { useParams: () => ({ applicationId: "42" }) },
    "@/lib/auth": { getStoredUser: () => ({ id: 7, role }), isAdminRole: (value) => ["admin", "super_admin"].includes(value) },
    "@/lib/api": recruitment(() => assert.fail("La consulta inicial no debe cambiar el estado")),
    "@/lib/alerts": {}, "@/lib/query-keys": { QK }, "@/lib/role-utils": load("lib/role-utils.ts"),
    "@/components/ui/marca-icono": { ListaMarcas: () => null }, "@/components/ui/modal": { Modal: () => null },
    "@/components/portal/etiquetas": load("components/portal/etiquetas.ts"), "@/lib/api/client": {},
    "@/lib/session-expired": load("lib/session-expired.ts", { "@/lib/auth": {} }),
    "@/components/ui/query-state": { ErrorState: "div", LoadingState: "div" },
  });
  return renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(Page)));
}

test("antes de elegir otro estado, la ficha no ofrece avisar ni permite guardar", () => {
  for (const role of ["admin", "super_admin"]) {
    const html = detail(role);
    assert.match(html, /<select [^>]*aria-label="Estado"/);
    assert.match(html, /<button [^>]*disabled=""[^>]*>Actualizar estado<\/button>/);
    assert.doesNotMatch(html, /type="checkbox"|Actualizar y avisar/);
  }
});

test("el colaborador asignado ve la postulación sin controles de cambio ni aviso", () => {
  const html = detail("collaborator");
  assert.match(html, /Perfil de prueba/);
  assert.match(html, /Solo administración puede cambiar el estado/);
  assert.doesNotMatch(html, /aria-label="Estado"|Asignar revisor|Actualizar estado|Actualizar y avisar|type="checkbox"/);
});
