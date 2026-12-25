import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement: h } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function load(file, modules, globals = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", ...Object.keys(globals)])((name) => modules[name] ?? require(name), exports, ...Object.values(globals));
  return exports;
}

const { EMPTY_FINDING, ReviewFindings } = load("components/security-reviews/review-findings.tsx", {
  "@tanstack/react-query": { useQueryClient: () => ({}) },
  "@/components/tasks/linked-tasks": { LinkedTasks: () => null },
  "@/lib/api": {},
  "@/lib/alerts": {},
  "@/lib/labels": { getFindingStatusLabel: String, getSeverityLabel: String },
  "@/lib/query-keys": { QK: {} },
});

function form(draft, canEdit = true) {
  const html = renderToStaticMarkup(h(ReviewFindings, {
    review: { id: 1, findings: [] }, tickets: [], ticketsError: false, canEdit, requested: null,
    draft: { ...EMPTY_FINDING, title: "Puerto abierto", ...draft }, setDraft() {}, editReview() {},
  }));
  return { html, asks: html.includes("Recomendación para corregirlo"), blocked: /<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Agregar/.test(html) };
}

test("un hallazgo crítico o alto pide recomendación o ticket antes de guardarse", () => {
  for (const severity of ["critical", "high"]) {
    const empty = form({ severity });
    assert.deepEqual([empty.asks, empty.blocked], [true, true], severity);
    assert.equal(form({ severity, recommendation: "   " }).blocked, true);
    assert.equal(form({ severity, recommendation: "Cerrarlo" }).blocked, false);
    assert.equal(form({ severity, create_ticket: true }).blocked, false);
  }
  for (const severity of ["medium", "low", "info"]) {
    const { asks, blocked } = form({ severity });
    assert.deepEqual([asks, blocked], [false, false], severity);
  }
  assert.equal(form({ severity: "critical" }, false).asks, false, "en solo lectura no hay formulario");
});

test("el motivo de un rechazo se lee aunque el servidor lo mande dentro de un objeto", async () => {
  class ApiError extends Error {}
  const reject = async (body) => {
    const { requestPublic } = load("lib/api/client.ts", {
      "@/lib/auth": {}, "@/lib/session-expired": { ApiError },
    }, { fetch: async () => ({ ok: false, status: 422, json: async () => body }) });
    return requestPublic("/x").then(() => assert.fail("debía rechazarse"), (error) => error.message);
  };
  assert.equal(await reject({ detail: "Falta el título" }), "Falta el título");
  assert.equal(await reject({ detail: { message: "Está en uso", in_use_by: 2 } }), "Está en uso");
  assert.equal(await reject({ message: "Revisa los datos" }), "Revisa los datos");
  assert.equal(await reject({ detail: [{ loc: ["body"] }] }), "Error 422");
});