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
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => Object.hasOwn(fixtures, name) ? fixtures[name] : require(name));
  return exports;
}

const { QK } = load("lib/query-keys.ts", { "@/lib/auth": {} });
const sesion = load("lib/session-expired.ts", { "@/lib/auth": {} });
const SUBIDO = "/api/v1/job-applications/42/attachments/5/download";
const FICHA = {
  application: { id: 42, status: "new", full_name: "Perfil de prueba", email: "perfil@example.invalid", cv_url: SUBIDO, portfolio_url: "javascript:alert(1)", created_at: "2026-12-25T02:30:00" },
  assignments: [{ id: 9, reviewer_user_id: 7, reviewer_name: "Revisa Dos", role: "interviewer" }],
  attachments: [{ id: 5, file_url: SUBIDO, file_name: "cv real.pdf", uploaded_by_user_id: 8, uploaded_by_name: null }],
  notes: [], reviews: [],
  timeline: [{ id: 1, event_type: "assignment", payload_json: '{"role":"reviewer"}', actor_name: "Jefa Uno", reviewer_name: "Revisa Dos" }],
};

function preparar({ role = "collaborator", error } = {}) {
  const client = new QueryClient();
  const key = QK.jobApplication(42);
  client.setQueryData(key, FICHA);
  if (error) client.getQueryCache().find({ queryKey: key }).setState({ status: "error", error });
  const { page, pieza } = cargarPostulacion(load, {
    "next/link": "a", "next/navigation": { useParams: () => ({ applicationId: "42" }) },
    "@/lib/auth": { getStoredUser: () => ({ id: 7, role }), isAdminRole: (r) => r === "admin" },
    "@/lib/api": {}, "@/lib/api/client": {}, "@/lib/alerts": {}, "@/lib/query-keys": { QK },
    "@/lib/session-expired": sesion, "@/lib/role-utils": load("lib/role-utils.ts"),
    "@/components/portal/etiquetas": load("components/portal/etiquetas.ts"),
    "@/components/ui/marca-icono": { ListaMarcas: () => null, ConMarca: ({ nombre }) => nombre },
    "@/components/ui/modal": { Modal: () => null },
    "@/components/ui/query-state": { ErrorState: ({ children }) => React.createElement("p", { role: "alert" }, children), LoadingState: "p" },
  });
  return { pieza, html: () => renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(page))) };
}

test("el revisor lee nombres y horas de Lima, y las pestañas ocultas conservan sus formularios", () => {
  const html = preparar().html();
  assert.match(html, /Revisa Dos<\/span><span>Entrevistador/);
  assert.match(html, /Revisa Dos \(Revisor\) por Jefa Uno/);
  assert.match(html, /24 dic\.? 2026/);
  assert.equal(html.match(/<div hidden="">/g).length, 4);
  assert.match(html, /Agregar nota interna/);
});

test("lo subido se descarga con sesión y un enlace que no es web no se puede pulsar", () => {
  const html = preparar().html();
  assert.match(html, /<button class="link-inline[^"]*" type="button">cv real\.pdf<\/button>/);
  assert.match(html, /<button class="button button-ghost" type="button">Ver CV<\/button>/);
  assert.doesNotMatch(html, /href="(?:javascript|\/api)/);
  assert.match(html, /Enlace no válido/);
});

test("un corte conserva la ficha con aviso; perder el acceso la retira", () => {
  const corte = preparar({ error: new Error("Failed to fetch") }).html();
  assert.match(corte, /Perfil de prueba/);
  assert.match(corte, /No se pudo actualizar la ficha/);
  const sinAcceso = preparar({ error: new sesion.ApiError("Postulación no encontrada", 404) }).html();
  assert.doesNotMatch(sinAcceso, /Perfil de prueba/);
  assert.match(sinAcceso, /Postulación no encontrada/);
});

test("un evento con datos ilegibles no rompe el historial", () => {
  const { detalleEvento } = preparar().pieza("textos");
  assert.equal(detalleEvento({ event_type: "note", payload_json: "{" }), "Nota interna");
  assert.equal(detalleEvento({ event_type: "status_change", payload_json: '{"from":"new","to":"offer"}' }), "De Nuevo a Oferta");
});

test("D-26: gestión puede quitar a cada revisor; el colaborador no ve la acción", () => {
  const gestion = preparar({ role: "admin" }).html();
  assert.match(gestion, /<span>Acciones<\/span>/);
  assert.match(gestion, /aria-label="Quitar a Revisa Dos como revisor"[^>]*>Quitar<\/button>/);
  const colaborador = preparar().html();
  assert.doesNotMatch(colaborador, /Quitar a|<span>Acciones<\/span>/);
});

test("D-26: la retirada de un revisor se lee en el historial", () => {
  const { detalleEvento, textoEvento } = preparar().pieza("textos");
  assert.equal(textoEvento("unassignment"), "Retirada de revisor");
  assert.equal(detalleEvento({ event_type: "unassignment", payload_json: '{"role":"interviewer"}',
    actor_name: "Jefa Uno", reviewer_name: "Revisa Dos" }), "Revisa Dos deja de revisar (entrevistador) por Jefa Uno");
});
