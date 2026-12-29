import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const render = (type, props) => renderToStaticMarkup(createElement(type, props));
function load(file, extra) {
  const path = file === "etiquetas" ? "portal/etiquetas.ts" :
    file === "projects" ? "ordenes/work-order-projects.tsx" : "ordenes/delivery-" + file + ".tsx";
  const source = readFileSync(new URL("../src/components/" + path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file + ".tsx", compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const output = {};
  compileFunction(outputText, ["require", "exports"])((key) => extra[key] ?? require(key), output);
  return output;
}

const labels = load("etiquetas", {});
const evidence = load("evidence", {
  "./delivery.module.css": {}, "@/components/portal/etiquetas": labels,
});
const req = (code, mandatory) => ({ code, label: code, responsible: "Equipo", guidance: "", mandatory });
const data = {
  project: "Web piloto", scope: "Entrega web", service: "Sitio inicial", quote: "COT-123", quote_version: 2,
  profiles: { web: [req("qa", true)], ot: [req("qa", true), req("plant", true)] },
  sla: req("sla", true), history: [], issues: [], documents: [], can_edit: true, windows: [], deployments: [],
};
const value = { profile: "web", support: false, evidence: [
  { code: "qa", document_id: 2, version: 1 }, { code: "plant" }, { code: "sla" }, { code: "extra-1", label: "Anexo" },
] };

test("al cambiar de perfil solo se envían los requisitos vigentes y los adicionales", () => {
  assert.deepEqual(evidence.selection(data, value).map((x) => x.code), ["qa", "extra-1"]);
  assert.equal(evidence.selection(data, { ...value, support: true, profile: "ot" }).length, 4);
  const html = render(evidence.EvidenceList, { value: { ...value, evidence: [value.evidence[0]] }, data });
  assert.match(html, /0 de 1 con sustento/);
  assert.match(html, /Versión sin vigencia/);
  assert.doesNotMatch(html, /Solicitar excepción/);
});

function view(query, editable = true) {
  const { DeliveryPanel } = load("panel", {
    "@/components/ui/empty-state": { EmptyState: ({ title }) => title },
    "@/components/ui/query-state": { LoadingState: ({ children }) => children, ErrorState: ({ children }) => children },
    "@/lib/api/delivery": {}, "@/lib/alerts": {}, "@/lib/query-keys": { QK: { orderDelivery: () => ["key"] } },
    "@/lib/session-expired": { ApiError: class extends Error {} },
    "@tanstack/react-query": { useQuery: () => query, useMutation: () => ({}), useQueryClient: () => ({}) },
    "./delivery-evidence": evidence, "./delivery.module.css": {},
    "./estado-detalle": { clasificarFallo: (e) => e === 403 ? "no-encontrado" : "conexion" },
    "next/link": ({ children }) => children,
  });
  return render(DeliveryPanel, { order: 5, project: 2, editable });
}

test("fallo de red, recuperación y pérdida de acceso con una versión en caché", () => {
  assert.match(view({ isError: true, error: 500 }), /No se pudo cargar/);
  assert.match(view({ data }), /Guardar borrador/);
  const offline = view({ data, isError: true, error: 500 });
  assert.match(offline, /Conservamos la última lectura/);
  assert.match(offline, /COT-123/);
  assert.doesNotMatch(view({ data, isError: true, error: 403 }), /COT-123|Guardar|Aprobar/);
  assert.doesNotMatch(view({ data }, false), /Guardar|Aprobar/);
});

test("el editor conserva el alcance completo y avisa antes de superar el límite de la API", () => {
  const scope = "📦".repeat(2000) + " última partida";
  const complete = view({ data: { ...data, scope } });
  assert.ok(complete.includes(scope));
  assert.doesNotMatch(complete, /hasta 32 000 caracteres|maxLength="2000"/i);
  const limit = "📦".repeat(32000);
  assert.doesNotMatch(view({ data: { ...data, scope: limit } }), /hasta 32 000 caracteres/);
  const invalid = view({ data: { ...data, scope: limit + "x" } });
  assert.match(invalid, /hasta 32 000 caracteres/);
  assert.match(invalid, /<button[^>]*disabled[^>]*>Guardar borrador/);
});

test("las firmas conservan el día de Lima y el enlace al documento del proyecto", () => {
  assert.equal(labels.fechaHora(null), "—");
  const row = {
    revision: 3, content: { ...value, evidence: [{ code: "qa", label: "Pruebas", document_id: 2 }] },
    created_at: "2026-12-26T02:00:00", created_by: 4, approved_at: "2026-12-26T05:00:00", approved_by: 5,
    documents: [{ id: 2, title: "Acta de pruebas", version: 1, owner: 6, reviewer: 7,
      verified_at: "2026-12-26T02:00:00", client_approved_at: "2026-12-26T05:00:00" }],
  };
  const html = render(evidence.RevisionDetail, { row, project: 19 });
  assert.match(html, /Aprobada en su momento · 25/);
  assert.match(html, /Aprobó #5 el 26/);
  assert.match(html, /Conformidad del cliente del 26/);
  assert.match(html, /projects\/19\?tab=docs#documento-2/);
});

test("el selector distingue el servicio contratado sin filtrar otros vínculos ni inferir permisos", () => {
  const react = require("react");
  const { WorkOrderProjects } = load("projects", {
    react: { ...react, useState: (initial) => react.useState(initial === false ? true : initial) },
    "./delivery-panel": {}, "@/components/ui/modal": { Modal: ({ children }) => children },
    "@/lib/alerts": {}, "@/lib/api/projects": {}, "@/lib/api/work-orders": {},
    "@/lib/query-keys": { QK: { workOrderProjects: () => "links", projects: () => "options" } },
    "@/lib/session-expired": {}, "./work-order-query-state": { isWorkOrdersForbidden: () => false },
    "./ordenes.module.css": {}, "next/link": ({ children }) => children,
    "@tanstack/react-query": {
      useMutation: () => ({}), useQueryClient: () => ({}),
      useQuery: ({ queryKey }) => ({ isSuccess: true, data: queryKey === "links" ? [] : [
        { id: 1, name: "Web", client_id: 2, service_id: 11 },
        { id: 2, name: "Operación", client_id: 2, service_id: 12 },
        { id: 3, name: "Piloto", client_id: 2, service_id: null },
        { id: 4, name: "Otro cliente", client_id: 99, service_id: 11 },
      ] }),
    },
  });
  const props = { orderId: 1, clientId: 2, canEdit: true, delivery: true, serviceId: 11 };
  const html = render(WorkOrderProjects, props);
  assert.equal(html.match(/Mismo servicio/g)?.length, 1);
  assert.equal(html.match(/Otro servicio/g)?.length, 1);
  assert.match(html, /sin expediente de entrega/);
  assert.match(html, /Piloto/);
  assert.doesNotMatch(html, /Otro cliente/);
  for (const overrides of [{ delivery: false }, { serviceId: null }, { portal: true }]) {
    assert.doesNotMatch(render(WorkOrderProjects, { ...props, ...overrides }), /Mismo servicio|Otro servicio/);
  }
});
