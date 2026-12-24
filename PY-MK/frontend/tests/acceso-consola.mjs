import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function panel(consola, { confirma = true, falla } = {}) {
  const states = [];
  let index = 0;
  const nodos = {};
  const llamadas = [];
  const runtime = require("react/jsx-runtime");
  const wrap = (make) => (type, props, key) => {
    if (type === "form") nodos.enviar = () => props.onSubmit({ preventDefault() {} });
    if (type === "input") nodos[props.type === "password" ? "secreto" : "usuario"] = props;
    if (type === "button" && props.type === "button") nodos.quitar = props.onClick;
    return make(type, props, key);
  };
  const responder = (nombre) => async (...args) => {
    llamadas.push([nombre, ...args]);
    if (falla) throw new Error(falla);
    return { id: 5 };
  };
  const fixtures = {
    react: { ...React, useState(initial) {
      const i = index++;
      if (!(i in states)) states[i] = initial;
      return [states[i], (value) => { states[i] = value; }];
    } },
    "react/jsx-runtime": { ...runtime, jsx: wrap(runtime.jsx), jsxs: wrap(runtime.jsxs) },
    "@/lib/api": { saveIntegrationCredentials: responder("guardar"), removeIntegrationCredentials: responder("quitar") },
    "@/lib/alerts": { confirmDelete: async () => confirma, notifySuccess: (texto) => llamadas.push(["aviso", texto]) },
    "@/lib/consolas": { fechaCorta: (iso) => iso },
  };
  const file = "components/consolas/acceso-consola.tsx";
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const mod = { exports: {} };
  compileFunction(outputText, ["require", "module", "exports"])((id) => fixtures[id] ?? require(id), mod, mod.exports);
  const draw = () => {
    index = 0;
    return renderToStaticMarkup(mod.exports.AccesoConsola({ consola: { id: 5, name: "Wazuh", ...consola }, onChange: (c) => llamadas.push(["cambio", c]) }));
  };
  return { html: draw(), draw, nodos, llamadas };
}

test("Guardar envía la credencial una vez y vacía los campos", async () => {
  const p = panel({ credentials_updated_at: null });
  assert.match(p.html, /Sin credencial/);
  assert.doesNotMatch(p.html, /Quitar</);
  p.nodos.usuario.onChange({ target: { value: "lector" } });
  p.nodos.secreto.onChange({ target: { value: "inventada" } });
  p.draw();
  await p.nodos.enviar();
  assert.deepEqual(p.llamadas, [["guardar", 5, { username: "lector", secret: "inventada" }], ["cambio", { id: 5 }], ["aviso", "Credencial guardada"]]);
  p.draw();
  assert.equal(p.nodos.secreto.value, "");
});

test("Con credencial guardada dice cuándo, pero no la rellena", () => {
  const p = panel({ credentials_updated_at: "2026-12-24T15:00:00" });
  assert.match(p.html, /Guardada el 2026-12-24T15:00:00Z/);
  assert.match(p.html, /Sustituir credencial/);
  assert.equal(p.nodos.secreto.value, "");
  assert.equal(p.nodos.secreto.type, "password");
});

test("Quitar pide confirmación", async () => {
  const no = panel({ credentials_updated_at: "2026-12-24T15:00:00" }, { confirma: false });
  await no.nodos.quitar();
  assert.deepEqual(no.llamadas, []);
  const si = panel({ credentials_updated_at: "2026-12-24T15:00:00" });
  await si.nodos.quitar();
  assert.deepEqual(si.llamadas[0], ["quitar", 5]);
});

test("Si el servidor no puede cifrar, lo dice y conserva lo escrito", async () => {
  const p = panel({ credentials_updated_at: null }, { falla: "El servidor no tiene una clave de cifrado válida. No se guardó nada." });
  p.nodos.secreto.onChange({ target: { value: "inventada" } });
  p.draw();
  await p.nodos.enviar();
  assert.match(p.draw(), /role="alert">El servidor no tiene una clave/);
  assert.equal(p.nodos.secreto.value, "inventada");
});
