import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function load(file, fixtures = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

const labels = load("components/ordenes/etiquetas.ts");
const formats = load("components/ninja-dev/etiquetas.ts");
const pieces = load("components/ordenes/piezas.tsx", {
  "./etiquetas": labels, "./ordenes.module.css": {}, "@/components/ninja-dev/etiquetas": formats,
});
const queue = load("app/(admin)/dashboard/work-requests/queue.ts");
const today = "2026-12-14";
const draft = {
  id: 7, number: "COT-22-1", version: 1, status: "draft", request_id: 22,
  currency: "PEN", subtotal: "100.00", tax: "18.00", total: "118.00", valid_until: today,
  items: [{ kind: "labor", description: "Instalación", quantity: "1", unit_price: "100", line_total: "100" }],
  events: [],
};

class ApiError extends Error {
  status = 409;
}

// Ejecutar los controles reales sin red. La API simulada registra método, URL y cuerpo.
function scenario(status, { quote = {}, edit = true, reviewer = false, note, confirm = true, conflict = false } = {}) {
  const q = {
    ...draft, review: { status, revision: 3, limit: "105.00", can_review: reviewer, note: null }, ...quote,
  };
  const calls = [], invalidations = [], notices = [], state = [];
  let cursor = 0, done;
  const api = load("lib/api/work-orders.ts", {
    "./client": {
      buildQuery: params => `?${new URLSearchParams(params)}`,
      request: async (url, { method, body }) => {
        calls.push({ url, method, body: body && JSON.parse(body) });
        if (conflict) throw new ApiError("La revisión cambió");
        return q;
      },
    },
  });
  const fixtures = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
        return [state[index], value => { state[index] = value; }];
      },
    },
    "next/link": ({ href, children }) => React.createElement("a", { href }, children),
    "next/navigation": { useParams: () => ({ id: "7" }), useRouter: () => ({}) },
    "@tanstack/react-query": {
      useQueryClient: () => ({
        invalidateQueries: ({ queryKey }) => invalidations.push(queryKey[0]),
        setQueryData() {},
      }),
      useQuery: () => ({ data: q }),
      useMutation: ({ mutationFn, onSuccess, onError }) => ({
        mutate(value) {
          done = mutationFn(value).then(data => onSuccess(data, value), error => onError(error, value));
        },
      }),
    },
    "@/lib/api": api,
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, key) => () => [key] }) },
    "@/lib/alerts": {
      askReason: async () => note,
      confirmAction: async () => confirm,
      notifySuccess: title => notices.push(title),
      notifyError: (title, message) => notices.push(message ?? title),
    },
    "@/lib/session-expired": { ApiError },
    "@/components/commercial/access": { useCommercialAccess: () => ({
      canRead: () => false, canWrite: code => code === "quotes" && edit,
    }) },
    "@/components/ninja-dev/etiquetas": formats,
    "@/components/ordenes/etiquetas": { ...labels, diaDeLima: () => today },
    "@/components/ordenes/ordenes.module.css": {},
    "@/components/ordenes/descargar-cotizacion": { DescargarCotizacion: () => "Descargar PDF" },
    "@/components/ordenes/piezas": pieces,
    "../../work-requests/queue": queue,
  };
  const editor = load("components/ordenes/editor-cotizacion.tsx", {
    ...fixtures, "./ordenes.module.css": {}, "./piezas": pieces, "./etiquetas": fixtures["@/components/ordenes/etiquetas"],
  });
  fixtures["@/components/ordenes/editor-cotizacion"] = editor;
  fixtures["@/components/ordenes/estado-detalle"] = load("components/ordenes/estado-detalle.tsx", {
    ...fixtures, "@/lib/session-expired": { ApiError, SessionExpiredError: class extends Error {} },
  });
  const Page = load("app/(admin)/dashboard/quotes/[id]/page.tsx", fixtures).default;
  function find(node, type, label) {
    if (!React.isValidElement(node)) return;
    if (node.type === type && (!label || node.props.children === label)) return node;
    for (const child of React.Children.toArray(node.props.children)) {
      const match = find(child, type, label);
      if (match) return match;
    }
  }
  function form() {
    cursor = 0;
    return editor.EditorCotizacion(find(Page(), editor.EditorCotizacion).props);
  }
  return {
    calls, invalidations, notices,
    html() { cursor = 0; return renderToStaticMarkup(Page()); },
    reload(newStatus) {
      q.review = { ...q.review, status: newStatus, revision: 4 };
      // React vuelve a montar el editor para esta revisión y conserva el estado de la pantalla.
      state.splice(1);
    },
    editDescription() {
      find(form(), "input").props.onChange({ target: { value: "Corrección" } });
    },
    async submit() {
      form().props.onSubmit({ preventDefault() {} });
      await done;
    },
    async click(label) {
      await find(form(), "button", label).props.onClick();
      await done;
    },
  };
}

test("La revisión se solicita por el total guardado con IGV y nunca equivale a enviar", async () => {
  const request = scenario("required");
  assert.match(request.html(), /Tope sin revisión/);
  assert.match(request.html(), /118[.,]00/);
  assert.doesNotMatch(request.html(), /Enviar cotización|Autorizar envío/);
  await request.click("Solicitar revisión");
  assert.deepEqual(request.calls, [{ method: "POST", url: "/quotes/7/review", body: { revision: 3, decision: "request" } }]);
  const manager = scenario("pending", { reviewer: true });
  assert.doesNotMatch(manager.html(), /Añadir ítem|Guardar borrador|Enviar cotización/);
  await manager.click("Autorizar envío");
  assert.deepEqual(manager.calls, [{ method: "POST", url: "/quotes/7/review", body: { revision: 3, decision: "approve" } }]);
});

test("La cotización autorizada o exenta se envía sin guardar otra vez", async () => {
  for (const status of ["approved", "not_required"]) {
    const view = scenario(status, { quote: { currency: "USD" } });
    assert.match(view.html(), /Enviar cotización/);
    await view.click("Enviar cotización");
    assert.deepEqual(view.calls, [{ method: "POST", url: "/quotes/7/send?revision=3", body: undefined }]);
    assert.deepEqual(view.invalidations, ["quotes", "workRequests", "allAlerts"]);
  }
  const cancelled = scenario("approved", { confirm: false });
  await cancelled.click("Enviar cotización");
  assert.deepEqual(cancelled.calls, []);
});

test("La edición de una autorización exige guardar la revisión sin enviar", async () => {
  const view = scenario("approved");
  view.editDescription();
  assert.match(view.html(), /anula la autorización/);
  assert.doesNotMatch(view.html(), /Enviar cotización|Solicitar revisión/);
  await view.submit();
  assert.equal(view.calls.length, 1);
  assert.equal(view.calls[0].method, "PUT");
  assert.equal(view.calls[0].url, "/quotes/7?revision=3");
  assert.equal(view.calls[0].body.items[0].description, "Corrección");
});

test("Devolver requiere una nota y la corrección debe guardarse antes de solicitar otra revisión", async () => {
  for (const note of [null, "   "]) {
    const view = scenario("pending", { reviewer: true, note });
    await view.click("Devolver con observaciones");
    assert.deepEqual(view.calls, []);
  }
  const view = scenario("pending", { reviewer: true, note: "  Ajustar la fecha  " });
  await view.click("Devolver con observaciones");
  assert.deepEqual(view.calls[0].body, { revision: 3, decision: "return", note: "Ajustar la fecha" });
  const changes = scenario("changes_requested", { quote: {
    review: { status: "changes_requested", revision: 4, note: "Ajustar la fecha", limit: "105.00" },
  } });
  assert.match(changes.html(), /Ajustar la fecha/);
  assert.doesNotMatch(changes.html(), /Solicitar revisión|Enviar cotización/);
});

test("El lector, el autor sin permiso de revisión y el borrador sin verificación no deciden", () => {
  for (const view of [
    scenario("pending"), scenario("pending", { reviewer: true, edit: false }), scenario(null, { quote: { review: null } }),
  ]) {
    assert.doesNotMatch(view.html(), /Autorizar envío|Devolver con observaciones|Añadir ítem|Enviar cotización/);
  }
});

test("La vigencia vencida y la falta de ítems impiden autorizar, solicitar revisión y enviar", () => {
  for (const quote of [{ valid_until: "2026-12-13" }, { items: [] }]) {
    for (const status of ["pending", "required", "approved", "not_required"]) {
      assert.doesNotMatch(scenario(status, { quote, reviewer: true }).html(), /Autorizar envío|Solicitar revisión|Enviar cotización/);
    }
  }
});

test("Si la revisión cambió se actualiza el detalle y la bandeja sin reintentar la decisión", async () => {
  const view = scenario("pending", { reviewer: true, conflict: true });
  await view.click("Autorizar envío");
  assert.deepEqual(view.notices, ["La revisión cambió"]);
  assert.deepEqual(view.invalidations, ["quotes", "workRequests", "allAlerts"]);
  assert.equal(view.calls.length, 1);
});

test("Un conflicto de edición conserva la copia local junto al borrador nuevo sin sobrescribirlo", async () => {
  const view = scenario("required", { conflict: true });
  view.editDescription();
  await view.submit();
  view.reload("pending");
  const html = view.html();
  assert.match(html, /Copia de tus cambios sin guardar/);
  assert.match(html, /Corrección/);
  assert.match(html, /Instalación/);
  assert.match(html, /En revisión de gerencia/);
  assert.doesNotMatch(html, /Guardar borrador/);
  assert.equal(view.calls.length, 1);
});

test("Un conflicto al devolver preserva la observación sin decidir sobre una revisión posterior", async () => {
  const view = scenario("pending", { conflict: true, reviewer: true, note: "Ajustar las horas de instalación" });
  await view.click("Devolver con observaciones");
  view.reload("approved");
  assert.match(view.html(), /Ajustar las horas de instalación/);
  assert.equal(view.calls.length, 1);
});
