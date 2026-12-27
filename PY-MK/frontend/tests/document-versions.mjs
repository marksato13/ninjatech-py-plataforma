import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(file, modules = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, name => modules[name] ?? require(name));
  return exports;
}

const doc = {
  id: 6, enabled: true, version: 3, title: "Acuerdo", expires_on: "2027-01-01",
  status: "active", visibility: "client", can_restore: true, expired: false,
  file_name: "acta.docx", file_url: "/api/v1/project-docs/6/download",
};
const validity = load("components/docs/document-validity.tsx");
const shared = {
  "@/lib/api": {}, "@/lib/alerts": {},
  "@/components/portal/etiquetas": load("components/portal/etiquetas.ts"),
};
const decision = load("components/portal/decision-documento.tsx", shared);
const markup = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));
const modal = { Modal: ({ isOpen, children }) => isOpen ? children : null };
const { ControlDocumento } = load("components/docs/control-documento.tsx", {
  ...shared,
  "@/lib/api/client": {},
  "@/lib/api/docs-api": load("lib/api/docs-api.ts", { "./client": {} }),
  "@/lib/session-expired": {},
  "@/lib/role-utils": { getDocVisibilityLabel: () => "Cliente" },
  "@/components/portal/decision-documento": decision,
  "@/components/ui/markdown-seguro": {},
  "@/components/ui/modal": modal,
  "./document-validity": validity,
  "./document-history": {},
});

test("la fecha conserva el día de Lima y distingue el vencimiento de la aprobación", () => {
  const render = override => markup(validity.DocumentValidity, { doc: { ...doc, ...override } });
  assert.match(render(), /Vigente hasta el.*01\/01\/2027/);
  assert.match(render({ expired: true }), /Venció el.*01\/01\/2027/);
  assert.match(render({ expires_on: null }), /Sin vencimiento/);
  const decide = override => markup(decision.DecisionDocumento, { doc: { ...doc, ...override }, esCliente: true });
  assert.match(decide(), /Aprobar/);
  assert.doesNotMatch(decide({ expired: true }), /Aprobar|Pedir cambios/);
  assert.match(decide({ expired: true, client_decision: "approved" }), /Aprobado por el cliente.*Documento vencido/);
});

test("lectura conserva el historial autorizado y el archivo. La renovación requiere escritura", () => {
  const read = markup(ControlDocumento, { doc, canUpload: false });
  assert.match(read, /Historial de versiones/);
  assert.match(read, /Descargar original/);
  assert.doesNotMatch(read, /Editar vigencia|Reemplazar DOCX|Deshabilitar/);
  const edit = markup(ControlDocumento, { doc: { ...doc, can_restore: false, client_decision: "approved" }, canUpload: true });
  assert.doesNotMatch(edit, /Historial de versiones/);
  assert.match(edit, /Reemplazar DOCX/);
  assert.match(edit, /Editar vigencia/);
  assert.doesNotMatch(markup(ControlDocumento, {
    doc: { ...doc, status: "draft", expired: true }, canUpload: true,
  }), /Publicar al cliente/);
});

test("el historial no expone una copia revocada y solo ofrece restaurar con escritura", () => {
  const data = [{ ...doc, id: 2, version: 1, title: "Original", created_at: "2026-04-28T20:00:00Z" }];
  let error = false;
  const { DocumentHistory } = load("components/docs/document-history.tsx", {
    ...shared,
    "@/lib/api/docs-api": {},
    "@/lib/query-keys": { QK: { documentVersions: (id, v) => [id, v] } },
    "@/lib/session-expired": {}, "@/components/ui/modal": modal, "./document-validity": validity,
    "@tanstack/react-query": {
      useQuery(opts) {
        assert.deepEqual(opts.queryKey, [6, 3]);
        return { data, isError: error, isSuccess: !error };
      },
      useMutation: () => ({ isPending: false }),
    },
  });
  assert.match(markup(DocumentHistory, { doc, writable: true }), /Original.*Restaurar versión 1/);
  assert.doesNotMatch(markup(DocumentHistory, { doc, writable: false }), /Restaurar/);
  assert.equal(markup(DocumentHistory, { doc: { ...doc, can_restore: false }, writable: true }), "");
  error = true;
  const html = markup(DocumentHistory, { doc, writable: true });
  assert.match(html, /Reintentar/);
  assert.doesNotMatch(html, /Original|Restaurar/);
});

test("la API identifica la revisión que se modifica, restaura o aprueba", async () => {
  const api = load("lib/api/docs-api.ts", {
    "./client": {
      buildQuery: params => "?" + new URLSearchParams(params).toString(),
      request: (url, options) => ({ url, ...options }),
    },
  });
  assert.equal((await api.listDocumentVersions(6)).url, "/project-docs/6/versions");
  const restore = await api.restoreDocumentVersion(6, 1, 3);
  assert.equal(restore.url, "/project-docs/6/versions/1/restore");
  assert.equal(restore.method, "POST");
  assert.deepEqual(JSON.parse(restore.body), { expected_version: 3 });
  const update = await api.updateProjectDoc(6, { expires_on: null, expected_version: 3 });
  assert.equal(update.method, "PUT");
  assert.deepEqual(JSON.parse(update.body), { expires_on: null, expected_version: 3 });
  const approval = await api.decideProjectDoc(6, "approved", null, 3);
  assert.equal(JSON.parse(approval.body).expected_version, 3);
  const upload = await api.uploadProjectDocFile(6, new File(["prueba"], "acta.docx"), 3);
  assert.equal(upload.url, "/project-docs/6/file?expected_version=3");
});
