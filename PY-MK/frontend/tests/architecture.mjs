import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const base = "app/(admin)/dashboard/architecture/";

function load(file, fixtures = {}) {
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(name => fixtures[name] ?? require(name), exports);
  return exports;
}

const button = load("components/ui/button.tsx");
const emptyState = load("components/ui/empty-state.tsx", {
  "./button": button, "./icon-container": load("components/ui/icon-container.tsx"),
});
class ApiError extends Error {
  constructor(status) { super(); this.status = status; }
}
const css = { default: {} };
const datos = load(base + "datos.ts");
const mapa = load(base + "mapa.tsx", { "./datos": datos, "./architecture.module.css": css });
const formulario = load(base + "formulario.tsx", {
  "@/components/ui/modal": { Modal: ({ title, children }) => React.createElement("div", { role: "dialog", "aria-label": title }, children) },
});
const editor = load(base + "editor.tsx", {
  "@/lib/api": {}, "@/lib/alerts": {}, "./datos": datos, "./formulario": formulario, "./architecture.module.css": css,
});
const modelBrowser = load(base + "model-browser.tsx", {
  "@/components/ui/button": button, "@/lib/alerts": {}, "@/lib/session-expired": { ApiError },
  "@/components/ui/empty-state": emptyState, "./architecture.module.css": css,
  "./datos": datos, "./editor": editor, "./mapa": mapa,
});
const path = "/dashboard/architecture";
const directory = "/dashboard/clients";
const clients = [{ id: 4, company_name: "Planta Sur" }, { id: 9, company_name: "Planta Norte" }];
const item = { id: 8, model_id: 1, name: "Almacén", element_type: "Node", layer: "technology",
  description: "Inventario de prueba", source_module: "devices", source_id: "17" };
const model = { id: 1, client_id: 4, name: "Distribución", state: "baseline", version: "2.0",
  status: "approved", adm_phase: "D", elements: [item] };
const second = { ...model, id: 2, client_id: 9, name: "Atención", state: "target",
  elements: [{ ...item, id: 11, model_id: 2, layer: "application", name: "Pedidos" }] };

function render({
  role = "collaborator", staff = [path, directory], blocked = [], level = "read", ready = true, checking = 0,
  sync = {}, levels = {},
  models = { isSuccess: true, data: [model, second] }, names = { isSuccess: true, data: clients },
} = {}) {
  const calls = [];
  const Page = load(base + "page.tsx", {
    "./model-browser": modelBrowser,
    "./editor": editor,
    "@/components/ui/button": button,
    "@/components/ui/empty-state": emptyState,
    "@/lib/api": {},
    "@/lib/session-expired": { ApiError },
    "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ cargado: ready, nivelDeRuta: route => levels[route] ?? level }) },
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, name) => () => [name] }) },
    "@tanstack/react-query": {
      useIsFetching: () => checking,
      useMutation: () => sync,
      useQuery: ({ queryKey: [key], enabled = true }) => {
        if (enabled) calls.push(key);
        if (key === "navMe") return { data: { role, staff, blocked } };
        return { isSuccess: false, ...(key === "architectureModels" ? models : names) };
      },
    },
  }).default;
  return { html: renderToStaticMarkup(React.createElement(Page)), calls };
}

test("Arquitectura no consulta modelos ni clientes con permisos pendientes, denegados o sin verificar", () => {
  for (const access of [
    { ready: false }, { ready: false, checking: 1 }, { role: "client" }, { role: "partner" },
    { level: "none" }, { staff: [directory] }, { blocked: [path] }, { blocked: ["/dashboard"] },
  ]) {
    const { html, calls } = render(access);
    assert.deepEqual(calls, ["navMe"]);
    assert.doesNotMatch(html, /Distribución|Planta Sur/);
  }
});

test("El listado ofrece los modelos permitidos y muestra la primera capa con elementos del modelo activo", () => {
  for (const role of ["super_admin", "admin", "collaborator"]) {
    const { html, calls } = render({ role });
    assert.deepEqual(calls, ["navMe", "architectureModels", "clients"]);
    for (const label of ["Planta Sur", "Planta Norte", "Distribución", "Atención", "Versión 2.0", "Actual",
      "Objetivo", "Fase ADM D", "Aprobado", "Almacén", "Node", "devices #17", "Inventario de prueba"]) {
      assert.ok(html.includes(label), label);
    }
    assert.match(html, /<table/);
    assert.doesNotMatch(html, /Pedidos|Crear|Editar|Eliminar/);
  }
});

test("Cada una de las cinco capas aísla sus filas y descarta elementos ajenos al modelo", () => {
  const labels = { motivation: "Motivación", business: "Negocio", application: "Aplicación",
    technology: "Tecnología", implementation: "Implementación" };
  for (const [layer, label] of Object.entries(labels)) {
    const elements = [{ ...item, layer }, { ...item, layer, id: 19, model_id: 2, name: "Ajeno" }];
    const { html } = render({ models: { isSuccess: true, data: [{ ...model, elements }] } });
    for (const name of Object.values(labels)) assert.ok(html.includes(name));
    assert.ok(html.includes(`capa de ${label}`));
    assert.match(html, /Almacén/);
    assert.doesNotMatch(html, /Ajeno/);
  }
});

test("Una consulta fallida no muestra información anterior ni se confunde con un resultado vacío", () => {
  const pending = render({ models: { isPending: true } });
  assert.match(pending.html, /Cargando modelos/);
  const failed = render({ models: { isError: true, data: [model] } });
  assert.match(failed.html, /No se pudieron cargar los modelos/);
  assert.match(failed.html, /Reintentar/);
  const forbidden = render({ models: { isError: true, error: new ApiError(403), data: [model] } });
  assert.match(forbidden.html, /No tienes permiso/);
  const empty = render({ models: { isSuccess: true, data: [] } });
  assert.match(empty.html, /No hay modelos disponibles/);
  for (const { calls, html } of [pending, failed, forbidden, empty]) {
    assert.deepEqual(calls, ["navMe", "architectureModels"]);
    assert.doesNotMatch(html, /Distribución|Planta Sur/);
  }
  const noElements = render({ models: { isSuccess: true, data: [{ ...model, elements: [] }] } });
  assert.match(noElements.html, /Este modelo aún no tiene elementos/);
});

test("Sin permiso de Clientes o al fallar esa consulta usa identificadores, incluso si hay nombres en caché", () => {
  const denied = render({ blocked: [directory] });
  assert.deepEqual(denied.calls, ["navMe", "architectureModels"]);
  const failed = render({ names: { isError: true, data: clients } });
  assert.match(failed.html, /No se pudieron cargar los nombres/);
  for (const { html } of [denied, failed]) {
    assert.doesNotMatch(html, /Planta Sur|Planta Norte/);
    assert.match(html, /Cliente #4/);
    assert.match(html, /Almacén/);
  }
});

test("la sincronización usa el identificador del modelo y un POST sin cuerpo", async () => {
  const calls = [];
  const result = { created: 2, updated: 0, unchanged: 1 };
  const { syncArchitectureTechnology } = load("lib/api/architecture.ts", {
    "./client": { request: (...args) => { calls.push(args); return result; } },
  });
  assert.equal(await syncArchitectureTechnology(17), result);
  assert.deepEqual(calls, [["/architecture/models/17/sync-technology", { method: "POST" }]]);
});

const editable = {
  role: "admin", level: "write", models: { isSuccess: true, data: [{ ...model, status: "draft", elements: [] }] },
};

test("solo los administradores con escritura pueden sincronizar un borrador, incluso vacío", () => {
  for (const role of ["admin", "super_admin"]) {
    const { html } = render({ ...editable, role });
    assert.match(html, /Sincronizar capa tecnológica/);
    assert.match(html, /Sincroniza el inventario/);
  }
  for (const props of [{ role: "collaborator" }, { level: "read" }, { blocked: [path] },
    { models: { isSuccess: true, data: [model] } },
    { models: { isSuccess: true, data: [{ ...model, status: "superseded" }] } },
  ]) {
    assert.doesNotMatch(render({ ...editable, ...props }).html, /Sincronizar capa tecnológica/);
  }
});

test("la espera bloquea un segundo envío y el resultado pertenece solo al modelo enviado", () => {
  const pending = render({ ...editable, sync: { variables: 1, isPending: true } });
  assert.match(pending.html, /<button[^>]*disabled=""[^>]*aria-busy="true"/);
  assert.match(pending.html, /Sincronizando…/);
  const sync = { variables: 1, isSuccess: true, data: { created: 2, updated: 0, unchanged: 4 } };
  const { html } = render({ ...editable, sync });
  assert.match(html, /Creados<\/dt><dd>2/);
  assert.match(html, /Actualizados<\/dt><dd>0/);
  assert.match(html, /Sin cambios<\/dt><dd>4/);
  const other = render({ ...editable, sync: { ...sync, variables: 2 } });
  assert.doesNotMatch(other.html, /Resultado de la sincronización/);
});

test("una denegación explícita de cualquiera de los cuatro orígenes oculta la sincronización", () => {
  for (const source of ["devices", "clients", "integrations", "services"]) {
    const route = "/dashboard/" + source;
    for (const props of [{ levels: { [route]: "none" } }, { blocked: [route] }]) {
      const { html } = render({ ...editable, ...props });
      assert.match(html, /Distribución/);
      assert.doesNotMatch(html, /Sincronizar capa tecnológica/);
    }
    assert.match(render({ ...editable, levels: { [route]: "read" } }).html, /Sincronizar capa tecnológica/);
  }
});

test("el aviso de edición en origen solo identifica los elementos tecnológicos marcados por el inventario", () => {
  function elementHtml(layer, flag) {
    const elements = [{ ...item, layer, properties_json: { inventory_sync: flag } }];
    return render({ models: { isSuccess: true, data: [{ ...model, elements }] } }).html;
  }
  assert.match(elementHtml("technology", true), /Sincronizado. Los cambios se hacen en el módulo de origen/);
  for (const flag of [false, undefined, "true"]) assert.doesNotMatch(elementHtml("technology", flag), /Sincronizado/);
  assert.doesNotMatch(elementHtml("business", true), /Sincronizado/);
});

test("un rechazo al sincronizar no se confunde con éxito ni se arrastra a otros modelos", () => {
  for (const [status, message] of [[403, /No tienes permiso/], [404, /ya no está disponible/],
    [409, /ya no admite/], [500, /No se pudo confirmar/]]) {
    const sync = { variables: 1, isError: true, error: new ApiError(status) };
    const { html } = render({ ...editable, sync });
    assert.match(html, /role="alert"/);
    assert.match(html, message);
    assert.doesNotMatch(html, /Resultado de la sincronización/);
    assert.doesNotMatch(render({ ...editable, sync: { ...sync, variables: 2 } }).html, message);
  }
});

// D-25: crear, editar y borrar desde la pantalla, con un mapa y una lista equivalente.
const ventas = { id: 31, model_id: 1, name: "Ventas", element_type: "Proceso de negocio", layer: "business" };
const erp = { id: 32, model_id: 1, name: "ERP", element_type: "Componente de aplicación", layer: "application" };
const enlace = { id: 41, model_id: 1, source_element_id: 32, target_element_id: 31, relationship_type: "serving", label: null };
const borrador = { ...model, status: "draft", elements: [ventas, erp], relationships: [enlace] };

test("D-25: gestión con escritura edita el modelo, sus elementos y sus relaciones", () => {
  const { html } = render({ role: "admin", level: "write", models: { isSuccess: true, data: [borrador] } });
  for (const texto of ["Nuevo modelo", "Editar modelo", "Borrar modelo", "Nuevo elemento", "Nueva relación"]) {
    assert.ok(html.includes(texto), texto);
  }
  assert.match(html, /aria-label="Editar Ventas"/);
  assert.match(html, /aria-label="Borrar Ventas"/);
  // La lista de relaciones dice lo mismo que el mapa.
  assert.match(html, /Relaciones \(1\)/);
  assert.match(html, /<td>ERP<\/td><td data-label="Relación">Sirve a<\/td><td data-label="Destino">Ventas<\/td>/);
  assert.match(html, /aria-label="Borrar relación: ERP sirve a Ventas"/);
  assert.match(html, /role="img" aria-label="Mapa de Distribución\. 2 elementos y 1 relaciones/);
  assert.match(html, /<text[^>]*>Negocio<\/text>[\s\S]*<text[^>]*>Aplicación<\/text>/);
});

test("D-25: sin escritura, en un modelo aprobado o en lo sincronizado no hay botones de cambio", () => {
  const sinBotones = /Editar modelo|Borrar modelo|Nuevo elemento|Nueva relación|Nuevo modelo|aria-label="(Editar|Borrar) /;
  for (const props of [{ role: "collaborator" }, { role: "admin", level: "read" }]) {
    const { html } = render({ ...props, models: { isSuccess: true, data: [borrador] } });
    assert.doesNotMatch(html, sinBotones);
    assert.match(html, /Mapa de Distribución/);
    assert.match(html, /Relaciones \(1\)/);
  }
  const aprobado = render({ role: "admin", level: "write", models: { isSuccess: true, data: [{ ...borrador, status: "approved" }] } }).html;
  assert.doesNotMatch(aprobado, /Editar modelo|Nuevo elemento|aria-label="Borrar Ventas"/);
  assert.match(aprobado, /Un modelo aprobado ya no se cambia/);
  const sincronizado = { ...ventas, properties_json: { inventory_sync: true } };
  const inventario = render({ role: "admin", level: "write",
    models: { isSuccess: true, data: [{ ...borrador, elements: [sincronizado, erp] }] } }).html;
  assert.match(inventario, /Del inventario/);
  assert.doesNotMatch(inventario, /aria-label="Borrar Ventas"/);
});

test("D-25: borrar explica qué se pierde", () => {
  assert.equal(datos.perdidaDeModelo(borrador), "Se borran sus 2 elementos y 1 relación. No se puede deshacer.");
  assert.equal(datos.perdidaDeElemento(borrador, 31),
    "También se borra la relación que lo une con otro elemento. No se puede deshacer.");
  assert.match(datos.perdidaDeElemento({ ...borrador, relationships: [enlace, { ...enlace, id: 42 }] }, 31),
    /se borran las 2 relaciones/);
  assert.match(datos.perdidaDeElemento({ ...borrador, relationships: [] }, 31), /No tiene relaciones/);
  const capas = datos.disposicion(borrador).filas.map((f) => f.capa);
  assert.deepEqual(capas, ["business", "application"]);
});
