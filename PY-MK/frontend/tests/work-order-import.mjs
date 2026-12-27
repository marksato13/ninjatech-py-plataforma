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
const base = "app/(admin)/dashboard/work-orders/";

function load(file, fixtures = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

const file = new File(["datos sintéticos"], "ordenes.xlsx");
const row = {
  row: 2, number: "EXT-1", quote: "COT-91-1", tax_id: "20123456789", currency: "PEN",
  amount: "123.45", status: "ready", reason: "Conservará la orden existente.",
};
const preview = {
  digest: "a".repeat(64), ready: 1, imported: 0,
  rows: [row,
    { ...row, row: 3, status: "duplicate", reason: "Ya vinculada" },
    { ...row, row: 4, status: "conflict", reason: "No coincide el importe" },
    { ...row, row: 5, status: "invalid", amount: null, reason: "Falta el importe" },
  ],
};
const result = { ...preview, imported: 1, ready: 0, rows: [{ ...row, status: "imported" }, ...preview.rows.slice(1)] };
const apiWith = client => load("lib/api/work-order-import.ts", { "./client": client });

test("La plantilla, la revisión y la confirmación usan el cliente compartido, el mismo archivo y su resumen", async () => {
  const calls = [];
  const api = apiWith({
    downloadFile: (url, name) => calls.push([url, name]),
    request: (url, options) => {
      calls.push([url, options]);
      return url.endsWith("preview") ? preview : result;
    },
  });
  await api.downloadOrderTemplate();
  const report = await api.importOrders({ file });
  assert.deepEqual(await api.importOrders({ file, preview: report }), result);
  assert.deepEqual(calls[0], ["/work-orders/import/template", "plantilla-ordenes.xlsx"]);
  assert.deepEqual(calls.slice(1).map(([url]) => url), ["/work-orders/import/preview", "/work-orders/import/confirm"]);
  for (const [, options] of calls.slice(1)) {
    assert.equal(options.method, "POST");
    assert.equal(options.body.get("file").name, file.name);
    assert.equal(await options.body.get("file").text(), await file.text());
  }
  assert.deepEqual([...calls[1][1].body.keys()], ["file"]);
  assert.equal(calls[2][1].body.get("digest"), preview.digest);
});

test("El cliente bloquea archivos inválidos y evita confirmar una conciliación incompleta o ya procesada", async () => {
  let sends = 0;
  const api = apiWith({ request: () => { sends++; return { ...preview, ready: 3 }; } });
  for (const invalid of [new File([], "nada.xlsx"), new File(["1"], "datos.xls"),
    new File([new Uint8Array(2 * 1024 * 1024 + 1)], "grande.xlsx")]) {
    await assert.rejects(api.importOrders({ file: invalid }));
  }
  for (const invalid of [result, { ...preview, ready: 0 }, { ...preview, digest: "" }]) {
    await assert.rejects(api.importOrders({ file, preview: invalid }));
  }
  assert.equal(sends, 0);
  await assert.rejects(api.importOrders({ file }), /resumen/);
});

const QK = new Proxy({}, { get: (_, name) => () => [name] });
function list(role, write = true, denied = "") {
  const access = {
    viewer: { id: 20, role }, canWrite: key => key === "work-orders" && write,
    canRead: key => key !== denied,
  };
  const OrderPage = load(base + "page.tsx", {
    "next/navigation": { useRouter: () => ({}), useSearchParams: () => new URLSearchParams() },
    "next/link": ({ children }) => React.createElement("a", {}, children),
    "@/components/dashboard/inicio/use-work-access": { useWorkAccess: () => ({ access }) },
    "@/lib/api": {}, "@/lib/query-keys": { QK },
    "@/lib/dashboard-filters": { lineInMode: () => () => true, listMode: () => "todo" },
    "@/lib/modo": { useModo: () => "todo" },
    "@/components/dashboard/chip-linea": { AvisoModo: () => null },
    "@/components/ordenes/etiquetas": { ORDEN: {} },
    "@/components/ordenes/piezas": { Insignia: () => null },
    "@/components/ordenes/valoracion": { ValorarOrden: () => null, OpinionClientes: () => "Opinión de los clientes" },
    "@/components/ninja-dev/etiquetas": {},
    "@/components/ordenes/ordenes.module.css": {},
    "@tanstack/react-query": { useQuery: ({ queryKey: [key] }) => ({
      data: key === "workOrders" ? [{ id: 1, number: "OT-1", external_number: "EXT-1", title: "Piloto" }] : [], isSuccess: true,
    }) },
  }).default;
  return renderToStaticMarkup(React.createElement(OrderPage));
}

test("Importar exige edición de órdenes y lectura de clientes y cotizaciones en un perfil administrador", () => {
  for (const role of ["super_admin", "admin"]) {
    assert.match(list(role), /Importar desde Excel/);
    assert.match(list(role), /Referencia de origen EXT-1/);
    assert.doesNotMatch(list(role, false), /Importar desde Excel/);
    for (const denied of ["work-orders", "quotes", "clients"]) {
      assert.doesNotMatch(list(role, true, denied), /Importar desde Excel/);
    }
  }
  for (const role of ["client", "partner", "collaborator"]) assert.doesNotMatch(list(role), /Importar desde Excel/);
});

class ApiError extends Error { constructor(message, status = 409) { super(message); this.status = status; } }
const corrections = load(base + "import-corrections.ts");
function render(upload = {}, selectedFile = file) {
  let handlers;
  const invalidations = [];
  const Dialog = load(base + "import-dialog.tsx", {
    "@/components/ui/button": load("components/ui/button.tsx"),
    "@/components/ui/modal": load("components/ui/modal.tsx"),
    "@/lib/api/work-order-import": apiWith({}), "@/lib/query-keys": { QK }, "@/lib/session-expired": { ApiError },
    "./import-dialog.module.css": {},
    "./import-corrections": corrections,
    react: { ...React, useState: initial => React.useState(initial === null ? selectedFile : initial) },
    "@tanstack/react-query": {
      useQueryClient: () => ({ invalidateQueries: ({ queryKey }) => invalidations.push(queryKey[0]) }),
      useMutation: options => {
        if (!options.onSettled) return {};
        handlers = options;
        return { variables: { file }, isSuccess: !!upload.data && !upload.isError && !upload.isPending, ...upload };
      },
    },
  }).default;
  return { html: renderToStaticMarkup(React.createElement(Dialog, { onClose() {} })), handlers, invalidations };
}

test("La vista previa distingue diferencias, exige revisión y evita repetir la importación", () => {
  const { html } = render({ data: preview });
  for (const label of ["Ya registradas", "Por corregir", "Con diferencias", "123.45", "No coincide el importe", "Conservará la orden existente."]) {
    assert.ok(html.includes(label));
  }
  assert.match(html, /Revisé el resumen/);
  assert.match(html, /disabled=""[^>]*>Confirmar importación/);
  const done = render({ data: result, isSuccess: true, variables: { file, preview } }).html;
  assert.match(done, /Importación terminada/);
  assert.doesNotMatch(done, /Confirmar importación|Revisé el resumen/);
});

test("La reimportación distingue filas ya registradas y errores del Excel y permite revisar sin confirmar", () => {
  const repeated = { ...preview, ready: 0, rows: preview.rows.slice(1) };
  const { html } = render({ data: repeated });
  assert.match(html, /Ya registradas \(1\)/);
  assert.match(html, /Por corregir \(1\)/);
  assert.match(html, /Volver a revisar/);
  assert.doesNotMatch(html, /Confirmar importación|Revisé el resumen/);
});

test("El error 422 muestra el motivo de la plantilla y tolera respuestas estructuradas", () => {
  for (const message of ["Falta la columna RUC", "[object Object]"]) {
    const { html } = render({ isError: true, error: new ApiError(message, 422) });
    assert.match(html, /Falta la columna RUC|No pudimos revisar el Excel/);
    assert.doesNotMatch(html, /object Object|Confirmar importación/);
  }
});

test("El 409 exige revisar otra vez. Solo la confirmación actualiza órdenes, solicitudes, cotizaciones y alertas", async () => {
  const { html, handlers, invalidations } = render({ isError: true, error: new ApiError(), variables: { file, preview } });
  assert.match(html, /Volver a revisar/);
  assert.doesNotMatch(html, /Confirmar importación/);
  await handlers.onSettled(preview, null, { file });
  assert.deepEqual(invalidations, []);
  await handlers.onSettled(null, new ApiError(), { file, preview });
  assert.deepEqual(invalidations, ["workOrders", "workRequests", "quotes", "allAlerts"]);
});

test("El TXT solo contiene la fila, el estado y motivos conocidos de cada incidencia", () => {
  const sensitive = {
    ...row, number: "=ORDEN()", quote: "@COT", tax_id: "20999999999", currency: "+PEN", amount: "-876.54",
  };
  const rows = [
    ...result.rows.slice(0, 2), row,
    { ...sensitive, row: 12, status: "conflict", reason: "La moneda o el total difieren de la cotización aprobada." },
    { ...sensitive, row: 20, status: "invalid", reason: "Falta el campo Importe. · Orden duplicada en el archivo." },
    { ...sensitive, row: 21, status: "invalid", reason: "RUC contiene una fórmula. Pega solo valores. · Cliente ficticio\n=SUM(1)" },
    { ...sensitive, row: 22, status: "conflict", reason: "@COT\t-876.54\n+PEN" },
    { ...sensitive, row: "23\n=SUM(2)", status: "invalid" },
  ];
  assert.deepEqual(corrections.correctionLines(rows), [
    "Fila 12 | Con diferencias | La moneda o el total difieren de la cotización aprobada.",
    "Fila 20 | Por corregir | Falta el campo Importe. Orden duplicada en el archivo.",
    "Fila 21 | Por corregir | RUC contiene una fórmula. Pega solo valores. Revisa los campos y el formato de la fila.",
    "Fila 22 | Con diferencias | Contrasta la orden con la cotización aprobada.",
  ]);
});

test("El botón de descarga indica el total de incidencias antes y después de confirmar", () => {
  for (const upload of [{ data: preview }, { data: result, variables: { file, preview } }]) {
    const { html } = render(upload);
    assert.match(html, /Descargar incidencias \(2\)/);
    assert.match(html, /aria-describedby="[^"]+"/);
    assert.match(html, /sin aplicar filtros/);
    const clean = { ...upload.data, rows: upload.data.rows.slice(0, 2) };
    assert.doesNotMatch(render({ ...upload, data: clean }).html, /Descargar incidencias/);
  }
  const rejected = { ...preview, ready: 0, rows: preview.rows.slice(-1) };
  assert.match(render({ data: rejected }).html, /Descargar incidencias \(1\)/);
});

test("Cambiar de libro, esperar una respuesta o recibir un error oculta el resultado anterior", () => {
  const another = new File(["otro contenido"], file.name);
  const stale = { data: preview, variables: { file } };
  for (const { html } of [
    render(stale, another),
    render({ ...stale, isPending: true }),
    render({ ...stale, isError: true, error: new ApiError() }),
    render({ ...stale, isPending: true, variables: { file, preview } }),
  ]) {
    assert.doesNotMatch(html, /Descargar incidencias|Confirmar importación|Conciliación de órdenes|EXT-1/);
  }
});
