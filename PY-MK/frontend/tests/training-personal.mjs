import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const folder = "components/formacion/";
const compiled = new Map();
const h = React.createElement;

function load(file, fixtures = {}) {
  if (!compiled.has(file)) {
    const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    compiled.set(file, compileFunction(outputText, ["exports", "require"]));
  }
  const exports = {};
  compiled.get(file)(exports, key => fixtures[key] ?? estados[key] ?? require(key));
  return exports;
}

function find(node, type, label) {
  if (!React.isValidElement(node)) return;
  if (node.type.name === "SkillRow" || node.type.name === "Adjuntar") return find(node.type(node.props), type, label);
  if (node.type === type && (!label || label === node.props.children || label === node.props["aria-label"])) return node;
  for (const child of React.Children.toArray(node.props.children)) {
    const result = find(child, type, label);
    if (result) return result;
  }
}

function scenario({ access = "write", tab = "skills", error, level = "Senior", empty = false, userId = 7, disabled = [] } = {}) {
  const calls = [], reads = [], refreshed = [], errors = [], states = [];
  const user = { id: userId, role: "collaborator" };
  const path = "/dashboard/formacion";
  const api = {
    createUserSkill: data => calls.push(["create", data]),
    updateUserSkill: (id, values) => calls.push(["update", id, values]),
    uploadCertificateFile: (id, file) => {
      calls.push(["upload", id, file.type]);
      return { status: "pending" };
    },
  };
  const data = {
    nav: { role: user.role, staff: [path], blocked: [] },
    skills: [{ id: 12, name: "Redes", is_active: true }],
    "user-skills": [
      { id: 1, user_id: 7, skill_id: 1, skill_name: "Linux", level, status: "approved" },
      { id: 2, user_id: 9, skill_id: 2, skill_name: "Ajena", level: "2", status: "pending" },
    ],
    certifications: [
      { id: 22, user_id: 7, name: "Certificado de prueba", effective_status: "approved", days_until_expiry: 6 },
      { id: 23, user_id: 9, name: "Certificación ajena", effective_status: "pending" },
    ],
  };
  if (empty) data.certifications = data["user-skills"] = [];
  let cursor = 0, done;
  const fixtures = {
    react: { ...React, useState(initial) {
      const i = cursor++;
      if (!(i in states)) states[i] = initial;
      return [states[i], next => { states[i] = next; }];
    } },
    "@/lib/auth": { getStoredUser: () => user },
    "@/lib/capsulas": { rutaDisponible: href => !disabled.includes(href) },
    "@/lib/api": api,
    "@/lib/alerts": { notifySuccess: () => {}, notifyError: text => errors.push(text) },
    "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => access, tienePermiso: () => false }) },
    "@/lib/hooks/use-pending-approvals": { TRAINING_PATH: path, usePendingApprovals: () => ({}) },
    "@/components/ui/marca-icono": { ConMarca: ({ nombre }) => nombre },
    "@/components/ui/empty-state": { EmptyState: ({ title, action }) => h("div", null, title, action?.label) },
    "next/navigation": { useRouter: () => ({}), usePathname: () => path, useSearchParams: () => new URLSearchParams({ tab }) },
    "@tanstack/react-query": {
      useQueryClient: () => ({ invalidateQueries: ({ queryKey }) => refreshed.push(queryKey), isFetching: () => 0 }),
      useQuery({ queryKey, enabled }) {
        const [key] = queryKey;
        if (enabled !== false) reads.push(queryKey);
        // Simula una recarga fallida que aún conserva la respuesta anterior.
        return { data: data[key], isSuccess: key !== error, isError: key === error };
      },
      useMutation: ({ mutationFn, onSuccess }) => ({
        mutate: value => { done = Promise.resolve(mutationFn(value)).then(onSuccess); },
      }),
    },
    "./formacion.module.css": {},
    "./credencial": { Credencial: ({ cert, children }) => h("article", null, cert.name, children) },
    "./utils": load(folder + "utils.ts"),
  };
  fixtures["@/lib/query-keys"] = load("lib/query-keys.ts", fixtures);
  const skills = load(folder + "mis-skills.tsx", fixtures);
  const certs = load(folder + "mis-certificaciones.tsx", fixtures);
  fixtures["@/components/formacion/mis-skills"] = skills;
  fixtures["@/components/formacion/mis-certificaciones"] = certs;
  for (const key of ["matriz-equipo", "mi-nivel", "niveles-equipo", "rutas-estudio", "tecnologias", "validar"]) {
    fixtures["@/components/formacion/" + key] = {};
  }
  const Page = load("app/(admin)/dashboard/formacion/page.tsx", fixtures).default;
  const props = { userId, canWrite: access === "write" };
  return {
    calls, reads, refreshed, errors,
    html() { cursor = 0; return renderToStaticMarkup(h(Page)); },
    skill() { cursor = 0; return skills.MisSkills(props); },
    certificates() { cursor = 0; return certs.MisCertificaciones(props); },
    wait: () => done,
  };
}

test("Mis habilidades conserva las etiquetas históricas y solo escribe tras elegir y guardar", async () => {
  const view = scenario();
  assert.match(view.html(), /Nivel anterior · Senior/);
  function select(value) {
    find(view.skill(), "select", "Nivel en Linux").props.onChange({ target: { value } });
  }
  select("4");
  assert.match(view.html(), /volverá a validación/);
  find(view.skill(), "button", "Cancelar").props.onClick();
  assert.doesNotMatch(view.html(), /Guardar nivel/);
  assert.deepEqual(view.calls, []);
  select("5");
  find(view.skill(), "button", "Guardar nivel").props.onClick();
  await view.wait();
  assert.deepEqual(view.calls, [["update", 1, { level: "5" }]]);
  assert.deepEqual(view.refreshed, [["user-skills"], ["certifications", "matrix"], ["approvals", "pending-count"]]);
});

test("La escala acepta solo los cinco niveles y no asigna uno a una etiqueta previa o ausente", () => {
  for (const [index, label] of ["Lo conozco", "Lo uso con ayuda", "Lo uso solo", "Lo enseño", "Referente"].entries()) {
    const html = scenario({ level: String(index + 1) }).html();
    assert.ok(html.includes(`Nivel ${index + 1} · ${label}`));
    assert.doesNotMatch(html, /Guardar nivel/);
  }
  for (const level of ["03", "3.0", "Mid", "6"]) {
    const html = scenario({ level }).html();
    assert.ok(html.includes("Nivel anterior · " + level));
    assert.doesNotMatch(html, /Guardar nivel/);
  }
  assert.match(scenario({ level: null }).html(), /Sin nivel registrado/);
});

test("Solo lectura conserva datos propios sin controles para declarar, modificar o subir archivos", () => {
  for (const tab of ["skills", "certificaciones"]) {
    const view = scenario({ tab, access: "read" });
    const html = view.html();
    assert.match(html, /Solo lectura/);
    assert.match(html, tab === "skills" ? /Linux/ : /Certificado de prueba/);
    assert.doesNotMatch(html, /Ajena|Certificación ajena|Registrar certificación|Adjuntar|Reemplazar|<select|<input|<form/);
    assert.ok(!view.reads.some(key => key[0] === "skills"));
    assert.doesNotMatch(scenario({ tab, empty: true, access: "read" }).html(), /Registrar certificación|Declarar habilidad/);
    assert.doesNotMatch(scenario({ tab, access: "none" }).html(), /Linux|Certificado de prueba/);
  }
});

test("Desactivar la cápsula de Formación oculta los datos previos y detiene las consultas personales", () => {
  for (const tab of ["skills", "certificaciones"]) {
    const disabled = [];
    const view = scenario({ tab, disabled });
    assert.match(view.html(), tab === "skills" ? /Linux/ : /Certificado de prueba/);
    const previousReads = view.reads.length;
    disabled.push("/dashboard/formacion");
    const html = view.html();
    assert.match(html, /role="alert".*Reintentar/);
    assert.doesNotMatch(html, /Linux|Certificado de prueba|Registrar certificación|Declarar habilidad|<select|<input|<form/);
    assert.ok(!view.reads.slice(previousReads).some(([key]) => ["skills", "user-skills", "certifications"].includes(key)));
    assert.deepEqual(view.calls, []);
  }
});

test("El cambio de perfil aísla las consultas y los errores retiran la caché de las dos pestañas", () => {
  for (const [tab, key] of [["skills", "user-skills"], ["certificaciones", "certifications"]]) {
    const view = scenario({ tab, error: key });
    const html = view.html();
    assert.match(html, /role="alert".*Reintentar/);
    assert.doesNotMatch(html, /Linux|Certificado de prueba|vence en|<input|<form|Aún no/);
    assert.deepEqual(view.reads.find(k => k[0] === key), [key, "mine", 7]);
    const other = scenario({ tab, userId: 9 });
    assert.doesNotMatch(other.html(), /Linux|Certificado de prueba/);
    assert.deepEqual(other.reads.find(k => k[0] === key), [key, "mine", 9]);
  }
  const html = scenario({ error: "skills" }).html();
  assert.match(html, /No se pudo cargar el catálogo/);
  assert.doesNotMatch(html, /Redes|Declarar habilidad/);
});

test("La escritura admite un PDF válido, rechaza tipo y tamaño incorrectos y no duplica el registro", async () => {
  const view = scenario({ tab: "certificaciones" });
  assert.match(view.html(), /type="file" accept="application\/pdf/);
  const attach = (type, size) => find(view.certificates(), "input").props.onChange({
    target: { files: [{ name: "prueba.pdf", type, size }] },
  });
  attach("text/plain", 48);
  attach("application/pdf", 5 * 1024 * 1024 + 1);
  assert.deepEqual(view.calls, []);
  assert.deepEqual(view.errors, ["Archivo no válido", "Archivo no válido"]);
  attach("application/pdf", 48);
  await view.wait();
  assert.deepEqual(view.calls, [["upload", 22, "application/pdf"]]);
  assert.deepEqual(view.refreshed, [["certifications"], ["approvals", "pending-count"]]);
  const empty = scenario({ tab: "certificaciones", empty: true }).html();
  assert.equal(empty.match(/Registrar certificación/g)?.length, 1);
});
