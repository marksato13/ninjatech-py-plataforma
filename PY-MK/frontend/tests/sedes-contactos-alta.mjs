import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

// D-27: el alta de sedes y contactos guarda solo al confirmar.
const require = createRequire(import.meta.url);
const ficha = "app/(admin)/dashboard/clients/[id]/";

/** Un componente con estado de verdad, sin DOM: se vuelve a llamar tras cada cambio. */
function montar(file, exportName, props, extra = {}) {
  const estado = [];
  let i = 0;
  const react = {
    ...require("react"),
    useState(inicial) {
      const k = i++;
      if (!(k in estado)) estado[k] = typeof inicial === "function" ? inicial() : inicial;
      return [estado[k], (v) => { estado[k] = typeof v === "function" ? v(estado[k]) : v; }];
    },
  };
  const avisos = [];
  const fixtures = {
    react, "@/lib/alerts": { notifySuccess: (t) => avisos.push(t), notifyError() {}, confirmDelete: async () => true },
    "@/components/ui/modal": { Modal: ({ children }) => children }, ...extra,
  };
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${ficha}${file}`, import.meta.url), "utf8"), {
    fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((n) => fixtures[n] ?? require(n), exports);
  return { arbol: () => { i = 0; return exports[exportName](props); }, avisos };
}

/** Elementos del árbol que cumplen `si`. */
function buscar(nodo, si, hallados = []) {
  if (Array.isArray(nodo)) nodo.forEach((n) => buscar(n, si, hallados));
  else if (nodo && typeof nodo === "object" && nodo.props) {
    if (si(nodo)) hallados.push(nodo);
    buscar(nodo.props.children, si, hallados);
  }
  return hallados;
}
const textoDe = (n) => (typeof n === "string" ? n : Array.isArray(n) ? n.map(textoDe).join("") : n?.props ? textoDe(n.props.children) : "");
const boton = (arbol, texto) => buscar(arbol, (n) => n.type === "button" && textoDe(n).includes(texto))[0];
const campo = (arbol, nombre) => buscar(arbol, (n) => n.type === "label" && textoDe(n).startsWith(nombre))[0]
  && buscar(buscar(arbol, (n) => n.type === "label" && textoDe(n).startsWith(nombre))[0], (n) => n.type === "input")[0];
const formulario = (arbol) => buscar(arbol, (n) => n.type === "form")[0];

const CAMPOS = [
  { name: "name", label: "Nombre", maxLength: 160, required: true },
  { name: "role", label: "Cargo", maxLength: 100 },
  { name: "is_primary", label: "Contacto principal", type: "checkbox" },
];

function abrir(crear) {
  const llamadas = { crear: [], cerrar: 0, ocupado: [] };
  const m = montar("formulario-alta.tsx", "Formulario", {
    campos: CAMPOS, confirmar: "Guardar contacto", exito: "Contacto creado",
    onCerrar: () => { llamadas.cerrar += 1; }, onOcupado: (v) => llamadas.ocupado.push(v),
    crear: (v) => { llamadas.crear.push(v); return crear(v); },
  });
  return { ...m, llamadas };
}

test("cancelar no crea nada y un nombre vacío no se envía", async () => {
  const f = abrir(async () => ({ id: 1 }));
  assert.equal(campo(f.arbol(), "Nombre").props.maxLength, 160);
  await formulario(f.arbol()).props.onSubmit({ preventDefault() {} });
  assert.deepEqual(f.llamadas.crear, []);
  assert.equal(campo(f.arbol(), "Nombre").props["aria-invalid"], true);
  boton(f.arbol(), "Cancelar").props.onClick();
  assert.deepEqual(f.llamadas.crear, []);
  assert.equal(f.llamadas.cerrar, 1);
});

test("al confirmar se guarda una sola vez, con los textos limpios y el principal elegido", async () => {
  let soltar;
  const f = abrir(() => new Promise((ok) => { soltar = ok; }));
  campo(f.arbol(), "Nombre").props.onChange({ target: { value: "  Ana Pérez " } });
  campo(f.arbol(), "Contacto principal").props.onChange({ target: { checked: true } });
  const envio = formulario(f.arbol()).props.onSubmit({ preventDefault() {} });
  // Mientras guarda: botones bloqueados, el diálogo no se cierra y un segundo envío no sale.
  assert.equal(boton(f.arbol(), "Guardando").props.disabled, true);
  assert.equal(boton(f.arbol(), "Cancelar").props.disabled, true);
  assert.deepEqual(f.llamadas.ocupado, [true]);
  await formulario(f.arbol()).props.onSubmit({ preventDefault() {} });
  soltar({ id: 9 });
  await envio;
  assert.deepEqual(f.llamadas.crear, [{ name: "Ana Pérez", role: null, is_primary: true }]);
  assert.equal(f.llamadas.cerrar, 1);
  assert.deepEqual(f.avisos, ["Contacto creado"]);
});

test("si el guardado falla, lo escrito se queda con el motivo del servidor", async () => {
  const f = abrir(async () => { throw new Error("El correo no es válido."); });
  campo(f.arbol(), "Nombre").props.onChange({ target: { value: "Recepción" } });
  campo(f.arbol(), "Cargo").props.onChange({ target: { value: "Mesa de partes" } });
  await formulario(f.arbol()).props.onSubmit({ preventDefault() {} });
  const arbol = f.arbol();
  assert.equal(f.llamadas.cerrar, 0);
  assert.equal(campo(arbol, "Nombre").props.value, "Recepción");
  assert.equal(campo(arbol, "Cargo").props.value, "Mesa de partes");
  assert.equal(textoDe(buscar(arbol, (n) => n.props.role === "alert")[0]), "El correo no es válido.");
  assert.equal(boton(arbol, "Guardar contacto").props.disabled, false);
  assert.deepEqual(f.llamadas.ocupado, [true, false]);
});

test("el botón de alta abre el formulario y no crea ningún registro por sí solo", async () => {
  let creados = 0;
  let abiertos = 0;
  const filas = { rows: [], edit() {}, added: async () => {}, updated: async () => {}, removed: async () => {} };
  const m = montar("tabla-editable.tsx", "TablaEditable", {
    rows: filas, columns: [{ label: "Nombre", field: "name" }], canEdit: true, failed: false, addLabel: "Nueva sede",
    texts: { title: "Sedes", empty: "Sin sedes", failed: "", saved: "", saveFailed: "", addFailed: "", confirm: "", confirmText: "" },
    create: async () => { creados += 1; return { id: 1, name: "Nueva sede" }; }, onAdd: () => { abiertos += 1; },
    save: async (r) => r, remove: async () => {},
  });
  await boton(m.arbol(), "Nueva sede").props.onClick();
  assert.equal(abiertos, 1);
  assert.equal(creados, 0);
});
