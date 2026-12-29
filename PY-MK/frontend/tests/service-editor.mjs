import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const h = React.createElement;

class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const live = { title: "Portal", category: null, summary: "Actual", description: null, price_label: null, is_public: true, active: true };
const draftOf = (status, extra = {}) => ({ ...live, title: "Portal nuevo", id: 7, service_id: 1, revision: 2, status, edit_version: 4, updated_at: "2026-12-24T10:00:00", ...extra });
const old = { ...live, id: 5, service_id: 1, revision: 1, status: "superseded", edit_version: 1, updated_at: "2026-12-20T10:00:00" };

/** Renderiza en el servidor y conserva los estados entre dibujos, para pulsar los controles reales. */
function editor(data, { canPublish = false, answer = true, fail } = {}) {
  const calls = [];
  const invalidated = [];
  const states = new Map();
  const controls = new Map();
  let slot = "";
  let index = 0;
  let closed = false;
  const call = (name, result) => async (...args) => {
    calls.push([name, ...args.slice(1)]);
    if (fail) throw fail;
    return result;
  };
  const store = { data };
  const fixtures = {
    react: { ...React, useState(initial) {
      const key = `${slot}:${index++}`;
      if (!states.has(key)) states.set(key, initial);
      return [states.get(key), (value) => states.set(key, value)];
    } },
    "@tanstack/react-query": {
      useQuery: () => { slot = "outer"; return { data: store.data, isError: store.data === "error", refetch() { calls.push(["reload"]); } }; },
      useQueryClient: () => {
        slot = `form-${store.data.draft?.edit_version ?? "live"}`;
        index = 0;
        return {
          setQueryData: (_, value) => { store.data = value; },
          invalidateQueries: ({ queryKey }) => { invalidated.push(queryKey[0]); },
        };
      },
    },
    "@/components/ui/button": { Button: ({ children, onClick, disabled, ...rest }) => {
      controls.set(rest["aria-label"] ?? children, { onClick, disabled: !!disabled });
      return h("button", null, children);
    } },
    "@/components/ui/date-label": { DateLabel: ({ value }) => value },
    "@/components/ui/modal": { Modal: ({ children, onClose }) => { controls.set("cerrar", { onClick: onClose }); return children; } },
    "@/components/ui/service-card": { ServiceCard: ({ service }) => h("article", null, `Tarjeta: ${service.title}`) },
    "@/components/ui/skeleton": { Skeleton: ({ label }) => label },
    "@/lib/alerts": {
      askReason: async () => answer && "Falta el precio", confirmAction: async () => answer,
      confirmApprove: async () => answer, confirmDelete: async () => answer, notifySuccess() {},
    },
    "@/lib/api": {
      saveServiceDraft: call("save", { live, draft: draftOf("draft", { edit_version: 5 }), history: [] }),
      submitServiceDraft: call("submit", { live, draft: draftOf("submitted", { edit_version: 6 }), history: [] }),
      publishServiceDraft: call("publish", { live, draft: null, history: [] }),
      returnServiceDraft: call("return", { live, draft: draftOf("draft"), history: [] }),
      discardServiceDraft: call("discard", { live, draft: null, history: [] }),
      restoreServiceRevision: call("restore", { live, draft: draftOf("draft", { edit_version: 1 }), history: [old] }),
    },
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, name) => () => [name] }) },
    "@/lib/session-expired": { ApiError },
  };
  const runtime = require("react/jsx-runtime");
  const wrap = (make) => (type, props, key) => {
    if (type === "input" && props.maxLength === 120) controls.set("nombre", (value) => props.onChange({ target: { value } }));
    if (type === "input" && props.type === "checkbox") controls.set(`interruptor-${controls.size}`, (checked) => props.onChange({ target: { checked } }));
    return make(type, props, key);
  };
  fixtures["react/jsx-runtime"] = { ...runtime, jsx: wrap(runtime.jsx), jsxs: wrap(runtime.jsxs) };
  fixtures["./package-diagram.module.css"] = {};
  for (const file of ["package-diagram", "offer-fields"]) {
    const exports = {};
    const fieldPath = "components/servicios/" + file + ".tsx";
    const compiled = ts.transpileModule(readFileSync(new URL("../src/" + fieldPath, import.meta.url), "utf8"), {
      fileName: fieldPath,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    compileFunction(compiled.outputText, ["require", "exports"])((name) => fixtures[name] ?? require(name), exports);
    fixtures["@/components/servicios/" + file] = fixtures["./" + file] = exports;
  }
  const file = "components/dashboard/service-editor.tsx";
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? require(name), exports);
  const draw = () => {
    controls.clear();
    slot = "outer";
    index = 0;
    return renderToStaticMarkup(h(exports.ServiceEditor, {
      service: { id: 1, slug: "portal", ...live }, services: [], canPublish, onClose: () => { closed = true; },
    }));
  };
  const press = async (name) => {
    const control = controls.get(name);
    assert.ok(control, `falta ${name}`);
    assert.ok(!control.disabled, `${name} está desactivado`);
    await control.onClick();
    await new Promise((done) => setImmediate(done));
    return draw();
  };
  return { html: draw(), draw, press, controls, calls, invalidated, isClosed: () => closed };
}

test("Sin cambios no hay nada que guardar ni enviar, y lo publicado se anuncia como tal", () => {
  const { html, controls } = editor({ live, draft: null, history: [] });
  assert.match(html, /Nada cambia en la web hasta que se apruebe/);
  assert.match(html, /Tarjeta: Portal/);
  assert.ok(controls.get("Guardar borrador").disabled);
  assert.ok(controls.get("Enviar a aprobar").disabled);
  assert.ok(!controls.has("Publicar") && !controls.has("Descartar borrador"));
});

test("La vista previa sigue lo escrito y enviar guarda antes lo que se ve en pantalla", async () => {
  const view = editor({ live, draft: null, history: [] });
  view.controls.get("nombre")("Portal web");
  assert.match(view.draw(), /Tarjeta: Portal web/);
  await view.press("Enviar a aprobar");
  assert.equal(view.calls[0][0], "save");
  assert.equal(view.calls[0][1], 0);
  assert.equal(view.calls[0][2].title, "Portal web");
  assert.deepEqual(view.calls[1], ["submit", 5]);
  assert.ok(view.invalidated.includes("openRevisions") && !view.invalidated.includes("services"));
});

test("Solo quien aprueba ve Publicar y Devolver, y solo sobre lo enviado", async () => {
  const data = { live, draft: draftOf("submitted", { edited_by_name: "Persona A" }), history: [] };
  const admin = editor(data);
  assert.match(admin.html, /Por aprobar/);
  assert.ok(!admin.controls.has("Publicar") && !admin.controls.has("Devolver"));
  assert.ok(!editor({ live, draft: draftOf("draft"), history: [] }, { canPublish: true }).controls.has("Publicar"));

  const owner = editor(data, { canPublish: true });
  assert.match(owner.html, /Preparado por Persona A/);
  await owner.press("Publicar");
  assert.deepEqual(owner.calls, [["publish", 4]]);
  for (const key of ["services", "highlights", "managedHighlights"]) assert.ok(owner.invalidated.includes(key), key);

  const back = editor(data, { canPublish: true });
  await back.press("Devolver");
  assert.deepEqual(back.calls, [["return", 4, "Falta el precio"]]);
  const canceled = editor(data, { canPublish: true, answer: false });
  await canceled.press("Publicar");
  await canceled.press("Devolver");
  assert.deepEqual(canceled.calls, []);
});

test("Una meta de formación se aprueba como ficha interna sin sugerir que se publica", () => {
  const draft = draftOf("submitted", { active: false, is_public: false, offer_details: { kind: "service", components: [], valid_from: null, valid_until: null, readiness: "training", training_goal: "Validar en el laboratorio" } });
  const view = editor({ live, draft, history: [] }, { canPublish: true });
  assert.ok(view.controls.has("Aprobar uso interno"));
  assert.ok(!view.controls.has("Publicar"));
});

test("Cambiar algo ya enviado retira Publicar: se aprobaría otra cosa", () => {
  const view = editor({ live, draft: draftOf("submitted"), history: [] }, { canPublish: true });
  view.controls.get("nombre")("Otro nombre");
  view.draw();
  assert.ok(!view.controls.has("Publicar"));
  assert.ok(!view.controls.get("Enviar a aprobar").disabled);
});

test("El motivo de la devolución se muestra y recuperar exige no tener borrador", async () => {
  const returned = editor({ live, draft: draftOf("draft", { review_note: "Falta el precio" }), history: [old] });
  assert.match(returned.html, /Para corregir:<\/strong> Falta el precio/);
  assert.ok(returned.controls.get("Recuperar la versión 1").disabled);
  const free = editor({ live, draft: null, history: [old] });
  await free.press("Recuperar la versión 1");
  assert.deepEqual(free.calls, [["restore", 5]]);
});

test("Un conflicto conserva lo escrito y ofrece cargar la última versión", async () => {
  const message = "Otra persona cambió este borrador. Actualiza antes de volver a guardar.";
  const view = editor({ live, draft: draftOf("draft"), history: [] }, { fail: new ApiError(message, 409) });
  view.controls.get("nombre")("Mi texto");
  view.draw();
  const html = await view.press("Guardar borrador");
  assert.match(html, /role="alert"/);
  assert.match(html, /Otra persona cambió este borrador/);
  assert.match(html, /Tarjeta: Mi texto/);
  await view.press("Descartar lo escrito y cargar la última versión");
  assert.deepEqual(view.calls.at(-1), ["reload"]);
});

test("Cerrar con cambios sin guardar pide confirmación", async () => {
  for (const answer of [true, false]) {
    const view = editor({ live, draft: null, history: [] }, { answer });
    view.controls.get("nombre")("Sin guardar");
    view.draw();
    await view.press("cerrar");
    assert.equal(view.isClosed(), answer);
  }
  const clean = editor({ live, draft: null, history: [] }, { answer: false });
  await clean.press("cerrar");
  assert.ok(clean.isClosed());
});